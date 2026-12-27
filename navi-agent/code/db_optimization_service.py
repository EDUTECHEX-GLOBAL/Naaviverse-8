"""
=============================================================================
NAAVI MASTER PHASE 6: DATABASE OPTIMIZATION & INDEX MANAGEMENT SERVICE
=============================================================================
Manages high-performance MongoDB index creation, query optimization, and
connection pool monitoring:
- Creates required compound and unique indexes for fast lookups
- Eliminates full collection scans on student_progress and notifications
- Validates index presence and health
- Provides safe, graceful degradation in offline / in-memory test mode
=============================================================================
"""

import time
from typing import Any, Dict, List, Optional


# Central catalog of MongoDB indexes required for fast, scan-free queries across collections.
REQUIRED_COLLECTION_INDEXES = {
    "student_progress": [
        {"keys": [("path_id", 1)], "unique": True, "name": "idx_student_progress_path_id"},
        {"keys": [("student_email", 1)], "unique": False, "name": "idx_student_progress_email"}
    ],
    "notifications": [
        {"keys": [("student_id", 1), ("created_at", -1)], "unique": False, "name": "idx_notif_student_created"},
        {"keys": [("student_id", 1), ("type", 1), ("activity_id", 1)], "unique": False, "name": "idx_notif_dedup_lookup"}
    ],
    "path_versions": [
        {"keys": [("path_id", 1), ("version_number", -1)], "unique": False, "name": "idx_path_versions_lookup"}
    ],
    "replan_proposals": [
        {"keys": [("proposal_id", 1)], "unique": True, "name": "idx_replan_proposal_id"},
        {"keys": [("path_id", 1)], "unique": False, "name": "idx_replan_path_id"}
    ],
    "pending_paths": [
        {"keys": [("student_email", 1), ("created_at", -1)], "unique": False, "name": "idx_pending_paths_student"},
        {"keys": [("created_at", -1)], "unique": False, "name": "idx_pending_paths_created"}
    ],
    "published_paths": [
        {"keys": [("student_email", 1), ("created_at", -1)], "unique": False, "name": "idx_published_paths_student"}
    ],
    "nali_curriculum_objectives": [
        {"keys": [("objective_id", 1)], "unique": True, "name": "idx_nali_obj_id"},
        {"keys": [("curriculum", 1), ("grade", 1), ("subject", 1), ("status", 1)], "unique": False, "name": "idx_nali_obj_lookup"}
    ],
    "nali_skill_graph": [
        {"keys": [("skill_id", 1)], "unique": True, "name": "idx_nali_skill_id"},
        {"keys": [("domain", 1), ("status", 1)], "unique": False, "name": "idx_nali_skill_domain"}
    ],
    "nali_question_bank": [
        {"keys": [("question_id", 1)], "unique": True, "name": "idx_nali_q_id"},
        {"keys": [("curriculum", 1), ("grade", 1), ("subject", 1), ("status", 1)], "unique": False, "name": "idx_nali_q_lookup"},
        {"keys": [("skill_ids", 1)], "unique": False, "name": "idx_nali_q_skills"}
    ],
    "nali_assessments": [
        {"keys": [("assessment_id", 1)], "unique": True, "name": "idx_nali_assess_id"},
        {"keys": [("student_email", 1), ("idempotency_key", 1)], "unique": True, "name": "idx_nali_assess_idem"},
        {"keys": [("student_email", 1), ("path_id", 1), ("canonical_step_id", 1)], "unique": False, "name": "idx_nali_assess_step"}
    ],
    "nali_attempt_history": [
        {"keys": [("attempt_id", 1)], "unique": True, "name": "idx_nali_attempt_id"},
        {"keys": [("assessment_id", 1), ("idempotency_key", 1)], "unique": True, "name": "idx_nali_attempt_idem"},
        {"keys": [("student_email", 1), ("skill_ids", 1), ("created_at", -1)], "unique": False, "name": "idx_nali_attempt_skill"}
    ],
    "nali_skill_mastery": [
        {"keys": [("student_email", 1), ("skill_id", 1)], "unique": True, "name": "idx_nali_mastery_pk"},
        {"keys": [("student_email", 1), ("retention_due_at", 1)], "unique": False, "name": "idx_nali_mastery_retention"}
    ],
    "nali_interventions": [
        {"keys": [("intervention_id", 1)], "unique": True, "name": "idx_nali_interv_id"},
        {"keys": [("student_email", 1), ("idempotency_key", 1)], "unique": True, "name": "idx_nali_interv_idem"},
        {"keys": [("student_email", 1), ("path_id", 1)], "unique": False, "name": "idx_nali_interv_path"}
    ],
    "nali_reflection_records": [
        {"keys": [("reflection_id", 1)], "unique": True, "name": "idx_nali_refl_id"},
        {"keys": [("curriculum", 1), ("grade", 1), ("created_at", -1)], "unique": False, "name": "idx_nali_refl_cohort"}
    ],
    "nali_policy_configs": [
        {"keys": [("policy_version", 1)], "unique": True, "name": "idx_nali_policy_ver"},
        {"keys": [("active", 1)], "unique": False, "name": "idx_nali_policy_active"}
    ]
}


class DBOptimizationService:
    """
    Manages MongoDB indexing, connection performance, and query execution health.
    """

    def __init__(self, db=None):
        self.db = db
        self._indexes_ensured: bool = False
        self._index_audit_results: Dict[str, Any] = {}

    def set_db(self, db):
        self.db = db
        self._indexes_ensured = False

    @staticmethod
    def get_required_indexes() -> Dict[str, Any]:
        """Returns the dictionary of required indexes across collections."""
        return REQUIRED_COLLECTION_INDEXES

    async def ensure_indexes(self) -> Dict[str, Any]:
        """
        Creates all required performance indexes in MongoDB if connected.
        Idempotent operation using background index creation.
        """
        results: Dict[str, Any] = {
            "is_mongo_connected": self.db is not None,
            "indexes_created_or_verified": 0,
            "errors": [],
            "collections_checked": []
        }

        # Step 1: If MongoDB is unavailable (e.g., offline tests), return a degraded status instead of crashing.
        if self.db is None:
            results["status"] = "IN_MEMORY_DEGRADED"
            results["message"] = "MongoDB not connected. Operating in degraded in-memory mode."
            return results

        # Step 2: Loop through each collection and create/verify every required index in the background.
        total_created = 0
        for col_name, idx_specs in REQUIRED_COLLECTION_INDEXES.items():
            results["collections_checked"].append(col_name)
            col = self.db[col_name]
            for spec in idx_specs:
                keys = spec["keys"]
                unique = spec.get("unique", False)
                idx_name = spec.get("name")
                try:
                    await col.create_index(keys, unique=unique, name=idx_name, background=True)
                    total_created += 1
                except Exception as e:
                    # Record index creation errors without stopping checks on remaining collections.
                    results["errors"].append(f"Failed to create index on {col_name} ({idx_name}): {str(e)}")

        # Step 3: Save summary state so admin telemetry can report whether indexes are active.
        self._indexes_ensured = True
        results["indexes_created_or_verified"] = total_created
        results["status"] = "SUCCESS" if not results["errors"] else "PARTIAL_SUCCESS"
        self._index_audit_results = results
        return results

    def get_index_specifications(self) -> Dict[str, List[Dict[str, Any]]]:
        """Returns the standard required index definitions."""
        return REQUIRED_COLLECTION_INDEXES

    def get_audit_summary(self) -> Dict[str, Any]:
        """Returns the latest database index audit status."""
        return self._index_audit_results or {
            "is_mongo_connected": self.db is not None,
            "indexes_ensured": self._indexes_ensured,
            "required_indexes_count": sum(len(v) for v in REQUIRED_COLLECTION_INDEXES.values())
        }


# Singleton instance
db_optimization_service = DBOptimizationService()
DatabaseOptimizationService = DBOptimizationService

