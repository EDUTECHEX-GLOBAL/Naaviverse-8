import sys
import os
sys.path.insert(0, os.path.dirname(__file__))

from observer_healing_service import observer_healing_service
from observer_agent import observer_agent

def run_all_healing_tests():
    sample_roadmap = {
        "path_title": "Bachelor of Science in Computer Science",
        "current_position": "Grade 11",
        "target_goal": "Bachelor of Science in Computer Science",
        "steps": [
            {
                "id": 1,
                "title": "Calculus Fundamentals",     # Passive title
                "description": "Short",                # Vague
                "prerequisites": [2],                  # Inversion (forward dependency)
                "duration": "0 Days",                  # Zero duration
                "completion_criteria": ""
            },
            {
                "id": 2,
                "title": "Master Linear Algebra",
                "description": "Comprehensive matrix decompositions and eigenvalue theory.",
                "prerequisites": [1],
                "duration": "1 Month",
                "completion_criteria": "Pass unit assessment with >= 85%"
            },
            {
                "id": 3,
                "title": "Execute Consular Visa Interview", # Sequence inversion (visa before admission!)
                "description": "Defend academic intent and funding.",
                "prerequisites": [2],
                "duration": "2 Weeks",
                "completion_criteria": "Receive visa approval"
            },
            {
                "id": 4,
                "title": "Submit Application Package",
                "description": "Transmit common application and transcripts.",
                "prerequisites": [2],
                "duration": "2 Weeks",
                "completion_criteria": "Receive submission confirmation"
            }
        ]
    }

    # 1. Test Initial Audit
    initial_audit = observer_agent.observe(sample_roadmap)
    print(f"--- 1. Initial Observer Score: {initial_audit['overall_quality_score']}/100 ---")
    print(f"Initial Issues: {len(initial_audit['issues'])}, Warnings: {len(initial_audit['warnings'])}")

    # 2. Test Batch Healing
    heal_res = observer_healing_service.heal_pathway(
        roadmap=sample_roadmap,
        current_position="Grade 11",
        target_goal="Bachelor of Science in Computer Science"
    )
    print(f"--- 2. Batch Healing Completed ---")
    print(f"Healed Score: {heal_res['new_score']}/100 (Old: {heal_res['old_score']}) -> Gain: +{heal_res['score_diff']} pts")
    print(f"Actions Taken ({len(heal_res['actions_taken'])}): {heal_res['actions_taken']}")

    healed_steps = heal_res["repaired_roadmap"]["steps"]
    
    # Assert Step 1 has active verb
    assert healed_steps[0]["title"].startswith("Master "), "Step 1 title should have active verb"
    # Assert Step 1 has no forward dependencies
    assert healed_steps[0]["prerequisites"] == [], "Step 1 prerequisites should be empty"
    # Assert Step 1 duration is fixed
    assert healed_steps[0]["duration"] == "1 Month", "Step 1 duration should be recalibrated"
    # Assert score improved
    assert heal_res["new_score"] > initial_audit["overall_quality_score"], "Score must strictly improve!"

    # 3. Test Single-Issue Targeted Healing
    single_issue = {
        "code": "passive_title",
        "dimension": "actionability_clarity",
        "step_id": 1,
        "what_is_wrong": "Title is passive",
        "suggested_action": "Rephrase title with active verb"
    }
    single_res = observer_healing_service.heal_pathway(
        roadmap=sample_roadmap,
        single_issue=single_issue
    )
    print(f"--- 3. Single-Issue Targeted Healing Completed ---")
    print(f"Single Healed Score: {single_res['new_score']}/100")
    assert single_res["repaired_roadmap"]["steps"][0]["title"].startswith("Master "), "Single issue should fix Step 1 title"

    print("\nALL OBSERVER HEALING TESTS COMPLETED WITH 100% SUCCESS!")

if __name__ == "__main__":
    run_all_healing_tests()
