import sys
import os
sys.path.insert(0, os.path.dirname(__file__))

from duration_service import calculate_path_duration, validate_path_duration, enforce_centralized_duration_on_roadmap

def run_tests():
    print("Running Centralized Duration Service Test Suite...\n" + "=" * 60)

    # Example A (Pre-admission runway: Grade 10 12m + Grade 11 12m + Grade 12 12m = 36m)
    res_a = calculate_path_duration(
        "Grade 10",
        "Bachelor's • Computer Science & Engineering • Vellore Institute of Technology • India"
    )
    print(f"Example A (Grade 10 -> B.Tech VIT): {res_a['total_duration_months']} months")
    assert res_a['total_duration_months'] == 36, f"Expected 36, got {res_a['total_duration_months']}"
    assert len(res_a['calculation']) == 3, f"Expected 3 stages, got {len(res_a['calculation'])}"

    # Example B (Grade 11 12m + Grade 12 12m = 24m)
    res_b = calculate_path_duration(
        "Grade 11",
        "Bachelor's • Computer Science & Engineering • Vellore Institute of Technology • India"
    )
    print(f"Example B (Grade 11 -> B.Tech VIT): {res_b['total_duration_months']} months")
    assert res_b['total_duration_months'] == 24, f"Expected 24, got {res_b['total_duration_months']}"

    # Example C (School student pre-admission runway = 36m)
    res_c = calculate_path_duration(
        "Grade 10",
        "Master's • Data Science • Carnegie Mellon University • USA"
    )
    print(f"Example C (Grade 10 -> Master's CMU): {res_c['total_duration_months']} months")
    assert res_c['total_duration_months'] == 36, f"Expected 36, got {res_c['total_duration_months']}"

    # Standard Master's from Grade 10 (pre-admission runway = 36m)
    res_c2 = calculate_path_duration(
        "Grade 10",
        "Master's • Computer Science • Stanford University • USA"
    )
    print(f"Example C2 (Grade 10 -> Master's Stanford): {res_c2['total_duration_months']} months")
    assert res_c2['total_duration_months'] == 36, f"Expected 36, got {res_c2['total_duration_months']}"

    # Example D (PhD from Grade 10 pre-admission runway = 36m)
    res_d = calculate_path_duration(
        "Grade 10",
        "PhD • Chemistry • UC Berkeley • USA"
    )
    print(f"Example D (Grade 10 -> PhD UC Berkeley): {res_d['total_duration_months']} months")
    assert res_d['total_duration_months'] == 36, f"Expected 36, got {res_d['total_duration_months']}"

    # Grade 9 to Bachelor's (12 + 12 + 12 + 12 = 48m)
    res_gr9 = calculate_path_duration(
        "Grade 9",
        "Bachelor's • Computer Science & Engineering • Vellore Institute of Technology • India"
    )
    print(f"Grade 9 -> B.Tech VIT: {res_gr9['total_duration_months']} months")
    assert res_gr9['total_duration_months'] == 48, f"Expected 48, got {res_gr9['total_duration_months']}"

    # Grade 12 to Bachelor's (12m)
    res_gr12 = calculate_path_duration(
        "Grade 12",
        "Bachelor's • Computer Science & Engineering • Vellore Institute of Technology • India"
    )
    print(f"Grade 12 -> B.Tech VIT: {res_gr12['total_duration_months']} months")
    assert res_gr12['total_duration_months'] == 12, f"Expected 12, got {res_gr12['total_duration_months']}"

    # Current stage progress: Halfway through Grade 10 (6 + 12 + 12 = 30m)
    res_prog1 = calculate_path_duration(
        "Currently halfway through Grade 10",
        "Bachelor's • Computer Science & Engineering • Vellore Institute of Technology • India"
    )
    print(f"Halfway through Grade 10: {res_prog1['total_duration_months']} months")
    assert res_prog1['total_duration_months'] == 30, f"Expected 30, got {res_prog1['total_duration_months']}"

    # Current stage progress: Grade 10, 3 months completed
    res_prog2 = calculate_path_duration(
        "Grade 10, 3 months completed",
        "Bachelor's • Computer Science & Engineering • Vellore Institute of Technology • India"
    )
    print(f"Grade 10, 3 months completed: {res_prog2['total_duration_months']} months")
    assert res_prog2['total_duration_months'] == 36, f"Expected 36, got {res_prog2['total_duration_months']}"

    # Architecture (Grade 10 pre-admission = 36m)
    res_arch = calculate_path_duration(
        "Grade 10",
        "Bachelor's • Architecture (B.Arch) • CEPT University • India"
    )
    print(f"Grade 10 -> B.Arch: {res_arch['total_duration_months']} months")
    assert res_arch['total_duration_months'] == 36, f"Expected 36, got {res_arch['total_duration_months']}"

    # Medicine (Grade 11 pre-admission = 24m)
    res_mbbs = calculate_path_duration(
        "Grade 11",
        "Medicine (MBBS) • AIIMS • India"
    )
    print(f"Grade 11 -> MBBS: {res_mbbs['total_duration_months']} months")
    assert res_mbbs['total_duration_months'] == 24, f"Expected 24, got {res_mbbs['total_duration_months']}"

    # UK Bachelor's (Grade 11 pre-admission = 24m)
    res_uk = calculate_path_duration(
        "Grade 11",
        "Bachelor's in Economics • University of Oxford • UK"
    )
    print(f"Grade 11 -> Oxford BA: {res_uk['total_duration_months']} months")
    assert res_uk['total_duration_months'] == 24, f"Expected 24, got {res_uk['total_duration_months']}"

    # UK Master's (Grade 12 pre-admission = 12m)
    res_uk_ms = calculate_path_duration(
        "Grade 12",
        "Master's in Finance • Imperial College London • UK"
    )
    print(f"Grade 12 -> Imperial MSc: {res_uk_ms['total_duration_months']} months")
    assert res_uk_ms['total_duration_months'] == 12, f"Expected 12, got {res_uk_ms['total_duration_months']}"

    # Practical skills
    res_prac = calculate_path_duration(
        "Beginner Python",
        "Build a Python Web Portfolio",
        category="practical"
    )
    print(f"Practical Skills: {res_prac['total_duration_months']} months")
    assert res_prac['total_duration_months'] == 6

    # Jobs & Careers (Senior target: 8 months, or Career switch: 12 months)
    res_jobs = calculate_path_duration(
        "Junior Developer",
        "Senior Software Engineer",
        category="jobs"
    )
    print(f"Jobs (Junior -> Senior): {res_jobs['total_duration_months']} months")
    assert res_jobs['total_duration_months'] == 8

    res_jobs_switch = calculate_path_duration(
        "Non-Tech Sales Associate",
        "Software Engineer Career Switch",
        category="jobs"
    )
    print(f"Jobs (Non-Tech Switch): {res_jobs_switch['total_duration_months']} months")
    assert res_jobs_switch['total_duration_months'] == 12

    # Non-Academic (Exam stress: 2m, Decision: 3m, Chronic: 4-6m)
    res_nonacad = calculate_path_duration(
        "High exam stress and anxiety",
        "Manage exam anxiety and build focus routine",
        category="non_academic"
    )
    print(f"Non-Academic: {res_nonacad['total_duration_months']} months")
    assert res_nonacad['total_duration_months'] in [2, 3, 4]

    # Roadmap Enforcement Test
    mock_roadmap = {
        "path_title": "Test Path",
        "total_duration": "48 months", # AI hallucinated wrong duration!
        "steps": [
            {"id": 1, "title": "Grade 10 Core", "duration": "Months 1-12"},
            {"id": 2, "title": "Grade 11 Core", "duration": "Months 13-24"},
            {"id": 3, "title": "Grade 12 Core", "duration": "Months 25-36"}
        ]
    }
    enforce_centralized_duration_on_roadmap(mock_roadmap, res_a)
    assert mock_roadmap["total_duration"] == "36 months", f"Expected 36 months, got {mock_roadmap['total_duration']}"
    assert mock_roadmap["total_duration_months"] == 36
    assert len(mock_roadmap["duration_calculation"]) == 3
    print("Roadmap enforcement test passed!")

    # University of Edinburgh AI Bachelor's from Grade 10 (pre-admission = 36m)
    res_edin = calculate_path_duration(
        "Grade 10 • General (K-10) Stream • CBSE • little flower • Hyderabad, Telangana, India",
        "Bachelor's • Artificial Intelligence • University of Edinburgh • UK"
    )
    print(f"Grade 10 -> Edinburgh AI Bachelor's: {res_edin['total_duration_months']} months")
    assert res_edin['total_duration_months'] == 36, f"Expected 36, got {res_edin['total_duration_months']}"
    assert len(res_edin['calculation']) == 3

    print("\n" + "=" * 60 + "\nALL 18 DURATION TESTS PASSED PERFECTLY!\n" + "=" * 60)

if __name__ == "__main__":
    run_tests()
