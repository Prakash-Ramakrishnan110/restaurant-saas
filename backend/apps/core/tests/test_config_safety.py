from __future__ import annotations

import pathlib
import re
import subprocess

import pytest

from config.settings.base import enforce_non_prod_db_guard


def test_startup_guard_blocks_railway_and_prod_hosts_in_non_prod():
    for env_name in ("local", "development", "dev", "test"):
        with pytest.raises(RuntimeError, match="REFUSING TO START"):
            enforce_non_prod_db_guard(env_name, "roundhouse.proxy.rlwy.net", [])
        with pytest.raises(RuntimeError, match="REFUSING TO START"):
            enforce_non_prod_db_guard(env_name, "db.servemyfood.up.railway.app", [])
        with pytest.raises(RuntimeError, match="REFUSING TO START"):
            enforce_non_prod_db_guard(env_name, "prod-db.internal", ["prod-db.internal"])

    # Local hosts are allowed in dev/test
    enforce_non_prod_db_guard("development", "127.0.0.1", ["prod-db.internal"])
    enforce_non_prod_db_guard("test", "postgres", ["prod-db.internal"])
    # Production env is allowed to connect to production DB
    enforce_non_prod_db_guard("production", "db.servemyfood.up.railway.app", [])


def test_secret_scan_tracked_files_contain_no_keys_or_remote_db_passwords():
    repo_root = pathlib.Path(__file__).resolve().parents[4]
    tracked = subprocess.check_output(
        ["git", "-C", str(repo_root), "ls-files"], text=True
    ).splitlines()

    private_key_re = re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")
    service_acct_re = re.compile(r'"type"\s*:\s*"service_account"')
    remote_pg_re = re.compile(
        r"postgres(?:ql)?://[^/\s:@$]+:[^/\s@$]+@(?!(?:localhost|127\.0\.0\.1|postgres)\b)",
        re.IGNORECASE,
    )

    findings: list[str] = []
    for rel in tracked:
        if rel.endswith((".jks", ".keystore", ".p12", ".pem")):
            findings.append(f"{rel}: tracked key/keystore file")
            continue
        if rel.startswith("docs/") or rel.endswith(
            ("test_config_safety.py", "test_native_auth_and_devices.py")
        ):
            continue
        p = repo_root / rel
        if not p.is_file() or p.stat().st_size > 2_000_000:
            continue
        try:
            text = p.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue
        for idx, line in enumerate(text.splitlines(), 1):
            if private_key_re.search(line):
                findings.append(f"{rel}:{idx} [PRIVATE_KEY]")
            if service_acct_re.search(line):
                findings.append(f"{rel}:{idx} [SERVICE_ACCOUNT]")
            if remote_pg_re.search(line) and "{" not in line:
                findings.append(f"{rel}:{idx} [REMOTE_DB_URL_WITH_CREDS]")

    assert findings == [], f"Secret scan findings (file:line only): {findings}"
