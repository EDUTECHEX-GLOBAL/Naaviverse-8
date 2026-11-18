import os
import sys
import time
import unittest
from pathlib import Path

# Add navi-agent/code to sys.path
code_dir = Path("navi-agent/code").resolve()
sys.path.insert(0, str(code_dir))
os.environ["SKIP_EXTERNAL_CALLS"] = "true"

suites = [
    ("Phase 1: Academic Graph Router", "test_academic_graph_router"),
    ("Phase 1: Path Uniqueness Agent", "test_path_uniqueness_agent"),
    ("Phase 1: Pre-Admission Pathway", "test_pre_admission_pathway"),
    ("Phase 2.1: Multi-Route Engine", "test_multi_route_engine"),
    ("Phase 2.2: Advanced Routes", "test_phase2_2_advanced_routes"),
    ("Phase 2.3: Progress & Replanning", "test_phase2_3_progress_and_replanning"),
    ("Phase 2.4: E2E Integration", "test_phase2_4_e2e_integration"),
    ("Phase 2.5: Production Readiness", "test_phase2_5_production_readiness"),
    ("Phase 3: Intelligent Planning Engine", "test_phase3_intelligent_planning_engine"),
    ("Phase 4: Agent Upgrades", "test_phase4_agent_upgrades"),
    ("Phase 5: Academic Navigation", "test_phase5_academic_navigation"),
    ("Phase 6: Performance Optimization", "test_phase6_performance_optimization"),
    ("Phase 7: Observer Evaluation", "test_phase7_observer_evaluation"),
    ("Phase 7.1: Validation & Hardening", "test_phase7_1_validation_and_hardening"),
    ("Phase 8 Stage 3: Canonical Benchmarks", "test_phase8_stage3_canonical_benchmarks"),
    ("Phase 8 Stage 4: Model & Prompt Comparison", "test_phase8_stage4_model_prompt_comparison"),
    ("Phase 8 Stage 5: Human Feedback Governance", "test_phase8_stage5_human_feedback_governance"),
    ("Phase 8 Stage 6: Continuous Improvement", "test_phase8_stage6_continuous_improvement"),
    ("Phase 8 Stage 7: Research Dashboard", "test_phase8_stage7_research_dashboard"),
]

total_ran = 0
total_passed = 0
total_failed = 0
total_errors = 0
suite_results = []

t_suite_start = time.perf_counter()

for title, mod_name in suites:
    print(f"\n==========================================")
    print(f"Running Suite: {title} ({mod_name})")
    print(f"==========================================")
    try:
        mod = __import__(mod_name)
        suite = unittest.defaultTestLoader.loadTestsFromModule(mod)
        runner = unittest.TextTestRunner(verbosity=1)
        res = runner.run(suite)
        ran = res.testsRun
        fails = len(res.failures)
        errs = len(res.errors)
        passed = ran - fails - errs

        total_ran += ran
        total_passed += passed
        total_failed += fails
        total_errors += errs

        status = "PASSED" if (fails == 0 and errs == 0) else "FAILED"
        suite_results.append((title, ran, passed, fails, errs, status))
        print(f"[{status}] {title}: {passed}/{ran} passed (Failures: {fails}, Errors: {errs})")
    except Exception as e:
        print(f"[ERROR] Failed to load/run {mod_name}: {e}")
        suite_results.append((title, 0, 0, 0, 1, f"ERROR: {e}"))
        total_errors += 1

total_duration = time.perf_counter() - t_suite_start

print("\n" + "=" * 70)
print("NAAVI MASTER REGRESSION TEST SUMMARY")
print("=" * 70)
for title, ran, passed, fails, errs, status in suite_results:
    print(f"  - {title:<40}: {passed:>3}/{ran:<3} [{status}]")
print("-" * 70)
print(f"Total Tests Executed : {total_ran}")
print(f"Total Tests Passed   : {total_passed}")
print(f"Total Tests Failed   : {total_failed}")
print(f"Total Test Errors    : {total_errors}")
print(f"Overall Pass Rate    : {round(total_passed / max(1, total_ran) * 100, 2)}%")
print(f"Total Execution Time : {total_duration:.2f}s")
print("=" * 70)

if total_failed > 0 or total_errors > 0:
    sys.exit(1)
sys.exit(0)

