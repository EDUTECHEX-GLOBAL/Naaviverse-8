import asyncio
import os
import sys
from pathlib import Path

code_dir = Path("navi-agent/code").resolve()
sys.path.insert(0, str(code_dir))
os.environ["SKIP_EXTERNAL_CALLS"] = "true"

from main import validate_profile_completeness, ProfileValidationRequest

async def test_validation():
    print("--- Test 1: Nested profile_data payload ---")
    req1 = ProfileValidationRequest(profile_data={
        "grade": 11,
        "education_system": "CBSE",
        "stream": "PCM + Computer Science",
        "weeklyAvailableHours": 20,
        "targetUniversity": "UC Irvine (Computer Science)",
        "standardized_tests": "SAT 1500",
        "financialSituation": "Standard"
    })
    res1 = await validate_profile_completeness(req1)
    print("Res 1:", res1)
    assert res1["is_complete"] is True
    assert res1["completeness_score"] == 100.0
    assert res1["recommended_intake_window"] == "Fall 2027 Admission"
    print("[PASS] Test 1 passed!")

    print("\n--- Test 2: Top-level fields payload (frontend exact shape) ---")
    req2_data = {
        "student_id": "test_student@gmail.com",
        "education_system": "CBSE",
        "current_grade": 11,
        "stream": "PCM + Computer Science",
        "cbse_10th_marks": 92.5,
        "weekly_study_availability_hours": 20,
        "target_qualification": "Bachelor's",
        "target_destination": "USA",
        "target_institutions": ["UC Irvine", "Purdue University"],
        "target_intake_term": "Fall 2027",
        "standardized_testing": {
            "sat_status": "PLANNED",
            "sat_target_score": 1500,
            "ielts_target_band": 7.5
        }
    }
    req2 = ProfileValidationRequest(**req2_data)
    res2 = await validate_profile_completeness(req2)
    print("Res 2:", res2)
    assert res2["is_complete"] is True
    assert res2["completeness_score"] == 100.0
    assert res2["recommended_intake_window"] == "Fall 2027 Admission"
    print("[PASS] Test 2 passed!")

    print("\n--- Test 3: Grade 9, 10, 12 intake window mappings ---")
    for g, exp in [("9", "Fall 2029 Admission"), ("10", "Fall 2028 Admission"), ("12", "Fall 2026 Admission")]:
        r = await validate_profile_completeness(ProfileValidationRequest(grade=g, education_system="CBSE", stream="PCM + CS"))
        assert r["recommended_intake_window"] == exp, f"Expected {exp}, got {r['recommended_intake_window']}"
    print("[PASS] Test 3 passed!")

    print("\nALL VERIFICATION TESTS COMPLETED SUCCESSFULLY!")

if __name__ == "__main__":
    asyncio.run(test_validation())

