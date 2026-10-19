#!/usr/bin/python3
"""Runs only inside the document namespace. No plugins, network, subprocesses or filesystem extraction."""
import hashlib
import io
import json
import os
import resource
import sys
import zipfile
import xml.etree.ElementTree as ET

resource.setrlimit(resource.RLIMIT_AS, (268435456, 268435456))
resource.setrlimit(resource.RLIMIT_CPU, (3, 3))
resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
resource.setrlimit(resource.RLIMIT_NOFILE, (32, 32))
sys.path.insert(0, '/pypdf.whl')
LIMIT = 131072
PARAGRAPH_TAGS = {
    '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p',
    '{http://purl.oclc.org/ooxml/wordprocessingml/main}p',
}
fragments = []
total = 0


def add(kind, locator, text):
    global total
    if not text:
        return
    encoded = text.encode('utf-8', errors='strict')
    total += len(encoded)
    if total > LIMIT or len(fragments) >= 128:
        raise ValueError('Document text output exceeded its limit')
    fragments.append({'kind': kind, 'locator': locator, 'text': text})


def xml_text(nodes):
    return '\n'.join(node.text for node in nodes if node.text and node.text.strip())


def paragraph_text(paragraph):
    parts = []

    def visit(node, root=False):
        if not root and node.tag in PARAGRAPH_TAGS:
            return
        if node.text and node.text.strip():
            parts.append(node.text)
        for child in node:
            visit(child)

    visit(paragraph, True)
    return '\n'.join(parts)


try:
    with open('/input', 'rb') as stream:
        data = stream.read(4194305)
    if len(data) > 4194304:
        raise ValueError('Document input exceeded its limit')
    kind = sys.argv[1]
    if kind == 'pdf':
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(data), strict=True)
        if reader.is_encrypted or len(reader.pages) > 64:
            raise ValueError('Encrypted or excessive-page PDF')
        if reader.metadata:
            for key, value in reader.metadata.items():
                add('pdf-metadata', 'info/' + str(key), str(value))
        metadata = reader.trailer['/Root'].get('/Metadata')
        if metadata is not None:
            raw = metadata.get_object().get_data()
            if len(raw) > LIMIT:
                raise ValueError('Excessive PDF XMP metadata')
            add('pdf-metadata', 'xmp', raw.decode('utf-8', errors='strict'))
        annotation_count = 0
        for index, page in enumerate(reader.pages):
            add('document', 'page/' + str(index + 1), page.extract_text())
            annotations = page.get('/Annots', [])
            for annotation_index, reference in enumerate(annotations):
                annotation_count += 1
                if annotation_count > 256:
                    raise ValueError('Excessive PDF annotations')
                annotation = reference.get_object()
                objects = [(annotation, 'page/' + str(index + 1) + '/annotation/' + str(annotation_index + 1))]
                popup = annotation.get('/Popup')
                if popup is not None:
                    objects.append((popup.get_object(), 'page/' + str(index + 1) + '/annotation/' + str(annotation_index + 1) + '/popup'))
                for value, locator in objects:
                    if '/AP' in value:
                        raise ValueError('PDF annotation appearance is not text-verifiable')
                    for key in ('/Contents', '/T', '/Subj', '/RC'):
                        text = value.get(key)
                        if text is None:
                            continue
                        if isinstance(text, str):
                            rendered = str(text)
                        elif hasattr(text, 'get_data'):
                            raw = text.get_data()
                            if len(raw) > LIMIT:
                                raise ValueError('Excessive PDF annotation text')
                            rendered = raw.decode('utf-8', errors='strict')
                        else:
                            raise ValueError('Unsupported PDF annotation text encoding')
                        add('pdf-metadata', locator + '/' + key[1:], rendered)
    elif kind == 'docx':
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            infos = archive.infolist()
            if len(infos) > 256 or len({info.filename for info in infos}) != len(infos) or sum(info.file_size for info in infos) > 2097152:
                raise ValueError('Excessive or ambiguous DOCX archive')
            if 'word/document.xml' not in {info.filename for info in infos}:
                raise ValueError('Missing DOCX document')
            for info in infos:
                if info.flag_bits & 1:
                    raise ValueError('Encrypted DOCX entry')
                if not info.filename.endswith('.xml') or not info.filename.startswith(('word/', 'docProps/')):
                    continue
                with archive.open(info) as stream:
                    raw = stream.read(1048577)
                if len(raw) > 1048576:
                    raise ValueError('DOCX XML exceeded limit')
                xml = raw.decode('utf-8', errors='strict')
                if '<!DOCTYPE' in xml.upper() or '<!ENTITY' in xml.upper():
                    raise ValueError('XML declarations are forbidden')
                root = ET.fromstring(xml)
                nodes = list(root.iter())
                if len(nodes) > 16384:
                    raise ValueError('Too many XML nodes')
                paragraphs = [node for node in nodes if node.tag in PARAGRAPH_TAGS]
                if paragraphs:
                    paragraph_node_ids = {id(node) for paragraph in paragraphs for node in paragraph.iter()}
                    for paragraph_index, paragraph in enumerate(paragraphs, 1):
                        text = paragraph_text(paragraph)
                        add('document', info.filename + '/paragraph/' + str(paragraph_index), text)
                    unsegmented = xml_text(node for node in nodes if id(node) not in paragraph_node_ids)
                    add('document', info.filename + '/unsegmented', unsegmented)
                else:
                    add('document', info.filename, xml_text(nodes))
    elif kind == 'text':
        add('document', 'text', data.decode('utf-8', errors='strict'))
    else:
        raise ValueError('Unsupported document format')
    isolation = {kind: os.readlink('/proc/self/ns/' + kind) for kind in ['net', 'pid', 'mnt']}
    with open('/proc/self/status') as stream:
        isolation['noCapabilities'] = any(line.startswith('CapEff:') and int(line.split()[1], 16) == 0 for line in stream)
    with open('/proc/net/route') as stream:
        isolation['routes'] = max(0, len(stream.read().strip().split('\n')) - 1)
    isolation['hostHomeVisible'] = os.path.exists('/home')
    print(json.dumps({'schemaVersion': 1, 'digest': hashlib.sha256(data).hexdigest(), 'fragments': fragments, 'isolation': isolation}, ensure_ascii=False))
except BaseException:
    # Parser diagnostics must not include raw document text, paths or metadata.
    print('Document parsing rejected the input', file=sys.stderr)
    sys.exit(2)
