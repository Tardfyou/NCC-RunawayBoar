# Isolated document parser dependency

`pypdf-6.1.3-py3-none-any.whl` was downloaded from the Python package index with:

```sh
python3 -m pip download --no-deps --only-binary=:all: pypdf==6.1.3 --dest vendor/python
```

SHA-256: `eb049195e46f014fc155f566fa20e09d70d4646a9891164ac25fa0cbcfcdbcb5`.

The worker imports this exact wheel inside an isolated network namespace. The wheel is not installed into the host Python environment. Its BSD-3-Clause license and notices are included inside the wheel under `pypdf-6.1.3.dist-info/licenses/`. The Node launcher verifies the wheel hash before every invocation. Python runtime: system CPython 3.12, Linux merged `/usr`, Bubblewrap required. Replacing the dependency requires reviewing its license/hash and rerunning parser regression tests.
