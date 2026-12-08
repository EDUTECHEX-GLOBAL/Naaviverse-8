import sys
from pathlib import Path
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent))
import main


def run_part7_acceptance():
    client = TestClient(main.app)
    admin_headers = {"X-API-Key": "naavi-graph-sec-token"}
    student_email = "sjte_accept_student@naavi.test"
    other_student = "sjte_other_student@naavi.test"
    student_headers = {"X-User-Email": student_email}
    other_headers = {"X-User-Email": other_student}

    # 1. Admin generates / saves an academic path
    roadmap_v1 = {
        "title": "CBSE Grade 11 -> B.S. CS (TU Munich)",
        "target_institution": "TU Munich",
        "authoritative_duration_months": 24.0,
        "steps": [
            {
                "step_id": 1,
                "id": 1,
                "canonical_step_id": "p7_s1",
                "title": "Math Diagnostic",
                "academic_stage": "Phase 1",
                "student_effort_hours": 10.0,
                "prerequisites": [],
                "mandatory_or_optional": "mandatory",
            },
            {
                "step_id": 2,
                "id": 2,
                "canonical_step_id": "p7_s2",
                "title": "Calculus Prep",
                "academic_stage": "Phase 2",
                "student_effort_hours": 40.0,
                "prerequisites": [1],
                "mandatory_or_optional": "mandatory",
            },
            {
                "step_id": 3,
                "id": 3,
                "canonical_step_id": "p7_s3",
                "title": "IELTS Prep",
                "academic_stage": "Phase 2",
                "student_effort_hours": 20.0,
                "prerequisites": [1],
                "mandatory_or_optional": "mandatory",
            },
            {
                "step_id": 4,
                "id": 4,
                "canonical_step_id": "p7_s4",
                "title": "Submit Uni-Assist",
                "academic_stage": "Phase 3",
                "student_effort_hours": 30.0,
                "prerequisites": [2, 3],
                "mandatory_or_optional": "mandatory",
            },
        ],
    }

    r_save = client.post("/api/paths/save", json={
        "current_position": "Grade 11 CBSE Science",
        "target_goal": "B.S. Computer Science at TU Munich",
        "profile": {"email": student_email, "name": "Test Student"},
        "roadmap_data": roadmap_v1,
        "content_category": "academics",
    })
    assert r_save.status_code == 200, r_save.text
    path_id = r_save.json()["db_id"]
    print("1. Saved pending academic path:", path_id)

    # Verify unpublished path is blocked for student
    r_unpub = client.get(f"/api/paths/{path_id}", headers=student_headers)
    assert r_unpub.status_code == 403, f"Expected 403 for unpublished path, got {r_unpub.status_code}"

    # 2 & 3. Admin publishes path & assigns to test student
    r_pub = client.put(
        f"/api/paths/{path_id}",
        headers=admin_headers,
        json={
            "roadmap_data": roadmap_v1,
            "status": "published",
            "edited_by": "pathengine.admin@gmail.com",
            "assign_to_student": student_email,
        },
    )
    assert r_pub.status_code == 200, r_pub.text
    assert r_pub.json()["status"] == "published"
    assert r_pub.json()["path_version"] == 1

    r_asgn = client.post(
        f"/api/admin/paths/{path_id}/assign",
        headers=admin_headers,
        json={"student_email": student_email},
    )
    assert r_asgn.status_code == 200, r_asgn.text
    print("2-3. Published path v1 & assigned to", student_email)

    # 4. Student retrieves assigned published path
    r_assigned = client.get("/api/student/assigned-paths", headers=student_headers)
    assert r_assigned.status_code == 200, r_assigned.text
    matches = [a for a in r_assigned.json()["assignments"] if a["path_id"] == path_id]
    assert len(matches) == 1 and matches[0]["path_version"] == 1
    print("4. Student sees published path v1")

    # 5 & 6. Student starts Step 1 & updates progress
    r_start = client.post(
        "/api/student-progress/activity/update",
        headers=student_headers,
        json={
            "path_id": path_id,
            "activity_id": "1",
            "status": "IN_PROGRESS",
            "time_spent_hours": 4.0,
            "idempotency_key": "p7_start_1",
        },
    )
    assert r_start.status_code == 200, r_start.text
    print("5-6. Student started Step 1 (4.0h)")

    # 7. Admin opens monitoring dashboard and sees update
    r_mon_st = client.get(f"/api/admin/monitoring/students?path_id={path_id}", headers=admin_headers)
    assert r_mon_st.status_code == 200
    assert len(r_mon_st.json()["students"]) == 1
    r_mon_ov = client.get("/api/admin/monitoring/overview", headers=admin_headers)
    assert r_mon_ov.status_code == 200
    assert r_mon_ov.json()["total_published_academic_paths"] >= 1
    print("7. Admin monitoring sees student & overview")

    # 8. Student completes Step 1 & submits evidence
    r_comp = client.post(
        "/api/student-progress/activity/update",
        headers=student_headers,
        json={
            "path_id": path_id,
            "activity_id": "1",
            "status": "COMPLETED",
            "time_spent_hours": 6.0,
            "uploaded_evidence": [{
                "evidence_type": "transcript",
                "title": "Diagnostic Report",
                "url_or_hash": "sha256:p7_diag_01",
            }],
            "idempotency_key": "p7_comp_1",
        },
    )
    assert r_comp.status_code == 200
    print("8. Student completed Step 1 with evidence (10% reported, 0% verified)")

    # 9. Admin sees evidence awaiting verification
    r_mon_det = client.get(f"/api/admin/monitoring/students/{path_id}", headers=admin_headers)
    assert r_mon_det.status_code == 200
    assert r_mon_det.json()["summary"]["progress_percentage"] == 10.0
    assert r_mon_det.json()["summary"]["verified_progress_percentage"] == 0.0

    # 10. Admin verifies the evidence
    r_ver = client.post(
        "/api/student-progress/evidence/verify",
        headers=admin_headers,
        json={"path_id": path_id, "activity_id": "1", "verified_by": "admin"},
    )
    assert r_ver.status_code == 200

    # 11 & 12. Both Student and Admin dashboards reflect verified completion (10% == 10%)
    r_stu_sum = client.get(f"/api/student-progress/{path_id}/summary", headers=student_headers)
    r_adm_det = client.get(f"/api/admin/monitoring/students/{path_id}", headers=admin_headers)
    assert r_stu_sum.json()["verified_progress_percentage"] == 10.0
    assert r_adm_det.json()["summary"]["verified_progress_percentage"] == 10.0
    print("9-12. Admin verified evidence; Student & Admin both show 10% reported / 10% verified")

    # 13 & 14. Student starts Step 2 & Admin sees new activity event
    r_s2 = client.post(
        "/api/student-progress/activity/update",
        headers=student_headers,
        json={
            "path_id": path_id,
            "activity_id": "2",
            "status": "IN_PROGRESS",
            "time_spent_hours": 2.0,
            "idempotency_key": "p7_start_2",
        },
    )
    assert r_s2.status_code == 200
    r_evs = client.get(f"/api/admin/monitoring/events?path_id={path_id}", headers=admin_headers)
    assert r_evs.status_code == 200
    assert any(e["activity_id"] == "2" and e["event_type"] == "ACTIVITY_STARTED" for e in r_evs.json()["events"])
    print("13-14. Student started Step 2; Admin event feed recorded ACTIVITY_STARTED")

    # 15 & 16. Student regenerates roadmap; Admin sees updated version & preserved progress
    r_sync = client.post(
        "/api/student-progress/sync-roadmap",
        headers=student_headers,
        json={"path_id": path_id, "new_roadmap_data": roadmap_v1, "trigger_reason": "Part 7 Regeneration"},
    )
    assert r_sync.status_code == 200
    assert r_sync.json()["version_number"] == 2

    # 17. Refresh both dashboards & verify consistency
    r_stu_sum2 = client.get(f"/api/student-progress/{path_id}/summary", headers=student_headers)
    r_adm_det2 = client.get(f"/api/admin/monitoring/students/{path_id}", headers=admin_headers)
    assert r_stu_sum2.json() == r_adm_det2.json()["summary"]
    assert r_stu_sum2.json()["verified_progress_percentage"] == 10.0
    assert r_stu_sum2.json()["in_progress_count"] == 1
    print("15-17. Regeneration preserved Step 1 (verified) & Step 2 (in_progress); Student & Admin summaries identical")

    # 18. Different student cannot access this student's private journey
    for ep in [
        f"/api/paths/{path_id}",
        f"/api/student-progress/{path_id}/summary",
        f"/api/student-progress/{path_id}/events",
    ]:
        r_forbid = client.get(ep, headers=other_headers)
        assert r_forbid.status_code == 403, f"Expected 403 on {ep}, got {r_forbid.status_code}"
    print("18. Student isolation enforced (HTTP 403 for unauthorized student)")

    # 19. Multi-path assignment: same student can hold >= 2 assigned academic paths
    r_save2 = client.post("/api/paths/save", json={
        "current_position": "Grade 11 CBSE Science",
        "target_goal": "B.S. Data Science at ETH Zurich",
        "profile": {"email": student_email, "name": "Test Student"},
        "roadmap_data": roadmap_v1,
        "content_category": "academics",
    })
    assert r_save2.status_code == 200
    path_id_2 = r_save2.json()["db_id"]
    r_pub2 = client.put(
        f"/api/paths/{path_id_2}",
        headers=admin_headers,
        json={"roadmap_data": roadmap_v1, "status": "published", "assign_to_student": student_email},
    )
    assert r_pub2.status_code == 200
    r_multi = client.get("/api/student/assigned-paths", headers=student_headers)
    assert r_multi.status_code == 200
    assigned_ids = {a["path_id"] for a in r_multi.json()["assignments"]}
    assert {path_id, path_id_2}.issubset(assigned_ids), f"Multi-path assignment failed: {assigned_ids}"
    print("19. Multi-path assignment verified for same student")

    # 20. Negative security tests: 401 unauth, 403 student on Admin, 403 X-User-Email spoof over Bearer
    assert client.get("/api/admin/monitoring/overview").status_code == 401
    assert client.get("/api/admin/monitoring/students").status_code == 401
    assert client.post("/api/student-progress/evidence/verify", json={"path_id": path_id, "activity_id": "1"}).status_code == 401

    other_token = main._issue_session_token(other_student, "student")
    spoof_headers = {"Authorization": f"Bearer {other_token}", "X-User-Email": student_email}
    assert client.get(f"/api/student-progress/{path_id}/summary", headers=spoof_headers).status_code == 403
    assert client.post("/api/student-progress/evidence/verify", headers=spoof_headers, json={"path_id": path_id, "activity_id": "1"}).status_code == 403
    assert client.post("/api/admin/monitoring/evidence/reject", headers=spoof_headers, json={"path_id": path_id, "activity_id": "1"}).status_code == 403
    assert client.post("/api/admin/monitoring/journey/note", headers=spoof_headers, json={"path_id": path_id, "note": "spoof"}).status_code == 403
    assert client.get("/api/admin/monitoring/overview", headers=spoof_headers).status_code == 403
    print("20. Negative security tests passed (401 unauth, 403 student-on-admin, 403 Bearer+X-User-Email spoof)")

    # 21. Production mode security checks: no ephemeral secret & no dev_bypass
    import os
    orig_env = os.environ.get("ENVIRONMENT")
    orig_jwt = os.environ.get("JWT_SECRET")
    orig_auth = os.environ.get("AUTH_SECRET")
    orig_int = os.environ.get("INTERNAL_SERVICE_SECRET")
    try:
        os.environ["ENVIRONMENT"] = "production"
        for k in ("JWT_SECRET", "AUTH_SECRET"):
            os.environ.pop(k, None)
        os.environ["INTERNAL_SERVICE_SECRET"] = "separate_internal_secret_only"
        ephemeral_blocked = False
        try:
            main._get_auth_signing_secret()
        except RuntimeError:
            ephemeral_blocked = True
        assert ephemeral_blocked, "Production mode must reject missing JWT_SECRET even when INTERNAL_SERVICE_SECRET is set"

        os.environ["JWT_SECRET"] = "test_prod_secret_key_for_verification_only"
        assert main._get_auth_signing_secret() == "test_prod_secret_key_for_verification_only"
        # Unauthenticated request in production must return 401 (no dev_bypass)
        r_prod_unauth = client.get(f"/api/student-progress/{path_id}/summary")
        assert r_prod_unauth.status_code == 401, f"Expected 401 in production, got {r_prod_unauth.status_code}"
    finally:
        if orig_env is None: os.environ.pop("ENVIRONMENT", None)
        else: os.environ["ENVIRONMENT"] = orig_env
        if orig_jwt is None: os.environ.pop("JWT_SECRET", None)
        else: os.environ["JWT_SECRET"] = orig_jwt
        if orig_auth is None: os.environ.pop("AUTH_SECRET", None)
        else: os.environ["AUTH_SECRET"] = orig_auth
        if orig_int is None: os.environ.pop("INTERNAL_SERVICE_SECRET", None)
        else: os.environ["INTERNAL_SERVICE_SECRET"] = orig_int
    print("21. Production mode security checks passed (no ephemeral secret, no dev_bypass)")
    print("ALL 21 PART 7 & PRODUCTION SECURITY TESTS PASSED!")


if __name__ == "__main__":
    run_part7_acceptance()
