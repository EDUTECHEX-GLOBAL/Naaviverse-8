import os
import sys
from pathlib import Path
import unittest

code_dir = Path("navi-agent/code").resolve()
sys.path.insert(0, str(code_dir))
os.environ["SKIP_DB_INIT"] = "true"
os.environ["SKIP_EXTERNAL_CALLS"] = "true"

from test_phase8_stage7_research_dashboard import TestPhase8Stage7ResearchDashboard

suite = unittest.defaultTestLoader.loadTestsFromTestCase(TestPhase8Stage7ResearchDashboard)
runner = unittest.TextTestRunner(verbosity=2)
result = runner.run(suite)
print(f"\nTotal: {result.testsRun}, Errors: {len(result.errors)}, Failures: {len(result.failures)}")
if not result.wasSuccessful():
    sys.exit(1)
else:
    sys.exit(0)
