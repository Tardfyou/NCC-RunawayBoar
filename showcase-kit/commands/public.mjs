import { tsImport } from 'tsx/esm/api'
const { reportReceiver } = await tsImport('../../scripts/report-demo.ts',import.meta.url)
reportReceiver().listen(9081,'127.0.0.1')
