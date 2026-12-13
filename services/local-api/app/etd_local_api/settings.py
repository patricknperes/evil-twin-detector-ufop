"""Fail-closed settings: private runtime secret and loopback binding are mandatory."""

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    host: str
    port: int
    token: str
    data_dir: Path
    import_gate_key: str = ""
    profile_id: str = ""
    laboratory_enabled: bool = False

    @classmethod
    def from_environment(cls) -> "Settings":
        host = os.getenv("ETD_API_HOST", "127.0.0.1")
        if host != "127.0.0.1":
            raise ValueError("ETD_API_HOST must be 127.0.0.1 (loopback only)")
        port = int(os.environ.get("ETD_API_PORT", "0"))
        if not 1 <= port <= 65535:
            raise ValueError("ETD_API_PORT must be between 1 and 65535")
        token = os.getenv("ETD_RUNTIME_TOKEN", "")
        if len(token) < 43 or len(token) > 512 or any(c.isspace() for c in token):
            raise ValueError("ETD_RUNTIME_TOKEN must be a private randomly generated secret")
        raw_path = os.getenv("ETD_DATA_DIR", "")
        if not raw_path or not Path(raw_path).is_absolute():
            raise ValueError("ETD_DATA_DIR must be an absolute application-private data directory")
        import_gate_key = os.getenv('ETD_IMPORT_GATE_KEY', '')
        if import_gate_key and (len(import_gate_key) != 64 or any(c not in '0123456789abcdef' for c in import_gate_key)):
            raise ValueError('ETD_IMPORT_GATE_KEY must be 32 random bytes in hex')
        return cls(host=host, port=port, token=token, data_dir=Path(raw_path).resolve(),
                   import_gate_key=import_gate_key, profile_id=os.getenv("ETD_PROFILE_ID", ""),
                   laboratory_enabled=os.getenv("ETD_LAB_SOURCE_ENABLED") == "1")
