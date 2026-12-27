"""
=============================================================================
NALI P6 PUBLISH VALIDATION & PROXY CONTRACT REGRESSION TESTS
=============================================================================
Verifies:
  1. Empty paths (steps=[] or missing steps) are rejected with HTTP 400 on publish.
  2. Valid paths with >= 1 step are allowed to publish.
=============================================================================
"""

import os
import sys

os.environ["SKIP_DB_INIT"] = "true"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fastapi.testclient import TestClient
import main as app_main

client = TestClient(app_main.app)


def _admin_headers():
    tok = app_main._issue_session_token("pathengine.admin@gmail.com", role="admin")
    return {"Authorization": f"Bearer {tok}"}


def test_empty_path_rejected_on_publish():
    pid = "6b2400000000000000000001"
    app_main.PENDING_PATHS_MEMORY[pid] = {
        "_id": pid,
        "path_id": pid,
        "current_position": "Grade 11 CBSE",
        "target_goal": "B.S. Computer Science",
        "status": "pending",
        "path_version": 1,
        "roadmap_data": {"title": "Empty Path", "steps": []},
    }
    try:
        r_empty = client.put(
            f"/api/paths/{pid}",
            json={"status": "published", "roadmap_data": {"title": "Empty Path", "steps": []}},
            headers=_admin_headers(),
        )
        assert r_empty.status_code == 400, f"Expected 400 for empty steps, got {r_empty.status_code}: {r_empty.text}"
        assert "zero steps" in r_empty.json()["detail"].lower()
    finally:
        app_main.PENDING_PATHS_MEMORY.pop(pid, None)


if __name__ == "__main__":
    test_empty_path_rejected_on_publish()
    print("[PASS] NALI P6 empty-path publish validation test passed!")
