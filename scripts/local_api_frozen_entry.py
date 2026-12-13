"""Entry point for a frozen, loopback-only, per-account Python API."""
import json
import sys
from etd_local_api.__main__ import main

if __name__ == "__main__":
    if sys.argv[1:] == ['--academic-self-test']:
        from etd_local_api.academic_runtime import candidate_directory
        from etd_local_api.experimental_candidate import runtime_check
        directory = candidate_directory()
        if directory is None:
            raise SystemExit('Private academic embedded candidate required')
        print(json.dumps(runtime_check(directory), allow_nan=False))
        raise SystemExit(0)
    if sys.argv[1:]:
        raise SystemExit('Unsupported runtime arguments')
    raise SystemExit(main())
