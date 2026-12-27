"""
=============================================================================
NALI UNIVERSAL CONTENT ONBOARDING & COVERAGE SERVICE
=============================================================================
Manages versioned curricula, grades, subjects, learning objectives, skill
prerequisite DAGs (with DFS cycle detection), and question/rubric banks.
New curricula are onboarded purely as data without modifying the NALI engine.
=============================================================================
"""

from typing import Any, Dict, List, Optional, Set
from nali_models import (
    ContentStatus,
    CurriculumObjective,
    DifficultyTier,
    NALIPolicyConfig,
    QuestionItem,
    QuestionType,
    SkillNode,
)


def _has_cycle(skill_nodes: Dict[str, List[str]]) -> bool:
    """DFS cycle detector across prerequisite skill DAG."""
    state: Dict[str, int] = {}  # 0=unvisited, 1=visiting, 2=visited

    def dfs(node: str) -> bool:
        st = state.get(node, 0)
        if st == 1:
            return True
        if st == 2:
            return False
        state[node] = 1
        for prereq in skill_nodes.get(node, []):
            if prereq in skill_nodes and dfs(prereq):
                return True
        state[node] = 2
        return False

    return any(dfs(n) for n in skill_nodes)


class NALIContentService:
    """
    Universal curriculum, skill DAG, and question bank registry with
    MongoDB persistence and in-memory fallback for offline tests.
    """

    BASELINE_SEED_VERSION = 5

    def __init__(self, db=None):
        self.db = db
        self._objectives: Dict[str, CurriculumObjective] = {}
        self._skills: Dict[str, SkillNode] = {}
        self._questions: Dict[str, QuestionItem] = {}
        self._policy: NALIPolicyConfig = NALIPolicyConfig()
        self._seed_universal_baseline()

    def set_db(self, db) -> None:
        self.db = db

    def validate_seed_integrity(self, strict: bool = False) -> Dict[str, Any]:
        """
        Validates schemas, prerequisite DAG acyclicity, skill mappings, and
        approval statuses across all in-memory/loaded baseline records.
        """
        errors: List[str] = []
        adj: Dict[str, List[str]] = {sid: list(s.prerequisite_skill_ids) for sid, s in self._skills.items()}
        if _has_cycle(adj):
            errors.append("Prerequisite cycle detected in skill graph")

        for sid, s in self._skills.items():
            if s.status != ContentStatus.APPROVED or not s.approved_by:
                errors.append(f"Skill '{sid}' is not approved")
            for pre in s.prerequisite_skill_ids:
                if pre not in self._skills:
                    errors.append(f"Skill '{sid}' references missing prerequisite '{pre}'")

        for oid, o in self._objectives.items():
            if o.status != ContentStatus.APPROVED or not o.approved_by:
                errors.append(f"Objective '{oid}' is not approved")
            if not o.skill_ids:
                errors.append(f"Objective '{oid}' has no mapped skill_ids")
            for sid in o.skill_ids:
                if sid not in self._skills:
                    errors.append(f"Objective '{oid}' references missing skill '{sid}'")

        for qid, q in self._questions.items():
            if q.status != ContentStatus.APPROVED or not q.approved_by:
                errors.append(f"Question '{qid}' is not approved")
            if not q.skill_ids or not q.q_matrix:
                errors.append(f"Question '{qid}' missing skill_ids or q_matrix")
            for sid in q.skill_ids:
                if sid not in self._skills:
                    errors.append(f"Question '{qid}' references missing skill '{sid}'")
            if q.question_type == QuestionType.MCQ and q.correct_answer not in q.options:
                errors.append(f"Question '{qid}' correct_answer not present in options")

        report = {
            "valid": len(errors) == 0,
            "seed_version": self.BASELINE_SEED_VERSION,
            "skills": len(self._skills),
            "objectives": len(self._objectives),
            "questions": len(self._questions),
            "errors": errors,
        }
        if strict and errors:
            raise ValueError("NALI baseline validation failed: " + "; ".join(errors))
        return report

    async def _upsert_seed_collection(
        self,
        collection,
        id_field: str,
        records: List[Dict[str, Any]],
    ) -> Dict[str, int]:
        """Idempotently inserts missing baseline docs or upgrades older system_seed versions."""
        stats = {"inserted": 0, "upgraded": 0, "skipped_existing": 0}
        for doc in records:
            item_id = doc[id_field]
            existing = await collection.find_one(
                {id_field: item_id},
                {"_id": 0, "content_version": 1, "approved_by": 1},
            )
            if existing is None:
                await collection.update_one(
                    {id_field: item_id},
                    {"$setOnInsert": doc},
                    upsert=True,
                )
                stats["inserted"] += 1
            elif (
                existing.get("approved_by") == "system_seed"
                and int(existing.get("content_version", 0)) < int(doc.get("content_version", 1))
            ):
                await collection.update_one({id_field: item_id}, {"$set": doc})
                stats["upgraded"] += 1
            else:
                stats["skipped_existing"] += 1
        return stats

    async def ensure_baseline_persisted(self) -> Dict[str, Any]:
        """
        Idempotently persists approved baseline objectives, skills, questions,
        and default policy config into MongoDB without duplicating or overwriting
        admin-curated records.
        """
        if self.db is None:
            return {"status": "skipped_no_db"}

        validation = self.validate_seed_integrity(strict=True)
        skill_stats = await self._upsert_seed_collection(
            self.db.nali_skill_graph,
            "skill_id",
            [s.model_dump() for s in self._skills.values()],
        )
        obj_stats = await self._upsert_seed_collection(
            self.db.nali_curriculum_objectives,
            "objective_id",
            [o.model_dump() for o in self._objectives.values()],
        )
        q_stats = await self._upsert_seed_collection(
            self.db.nali_question_bank,
            "question_id",
            [q.model_dump() for q in self._questions.values()],
        )

        # Policy config: insert readiness_v1 only if missing; never hijack an existing active policy
        default_policy = NALIPolicyConfig()
        policy_stats = {"inserted": 0, "skipped_existing": 0}
        existing_policy = await self.db.nali_policy_configs.find_one(
            {"policy_version": default_policy.policy_version},
            {"_id": 1},
        )
        if existing_policy is None:
            any_active = await self.db.nali_policy_configs.find_one({"active": True}, {"_id": 1})
            policy_doc = default_policy.model_dump()
            if any_active is not None:
                policy_doc["active"] = False
            await self.db.nali_policy_configs.update_one(
                {"policy_version": default_policy.policy_version},
                {"$setOnInsert": policy_doc},
                upsert=True,
            )
            policy_stats["inserted"] = 1
        else:
            policy_stats["skipped_existing"] = 1

        return {
            "status": "ok",
            "seed_version": self.BASELINE_SEED_VERSION,
            "validation": validation,
            "nali_skill_graph": skill_stats,
            "nali_curriculum_objectives": obj_stats,
            "nali_question_bank": q_stats,
            "nali_policy_configs": policy_stats,
        }

    async def load_from_db(self) -> Dict[str, Any]:
        """
        Loads persisted NALI skills, objectives, questions, and active policy
        from MongoDB into memory so service restarts rely on persisted Atlas data.
        """
        if self.db is None:
            return {"status": "skipped_no_db"}

        loaded_skills = 0
        async for doc in self.db.nali_skill_graph.find({}, {"_id": 0}):
            sk = SkillNode(**doc)
            self._skills[sk.skill_id] = sk
            loaded_skills += 1

        loaded_objectives = 0
        async for doc in self.db.nali_curriculum_objectives.find({}, {"_id": 0}):
            obj = CurriculumObjective(**doc)
            self._objectives[obj.objective_id] = obj
            loaded_objectives += 1

        loaded_questions = 0
        async for doc in self.db.nali_question_bank.find({}, {"_id": 0}):
            q = QuestionItem(**doc)
            self._questions[q.question_id] = q
            loaded_questions += 1

        policy_doc = await self.db.nali_policy_configs.find_one({"active": True}, {"_id": 0})
        if policy_doc:
            self._policy = NALIPolicyConfig(**policy_doc)

        return {
            "status": "ok",
            "loaded_skills": loaded_skills,
            "loaded_objectives": loaded_objectives,
            "loaded_questions": loaded_questions,
            "active_policy_version": self._policy.policy_version,
        }

    def _seed_universal_baseline(self) -> None:
        """
        Seeds approved baseline objectives, skills, and diagnostic items across
        multiple curricula, grades, and domains so NALI is immediately testable
        across CBSE 10/11/12, ICSE, IB, Common Core, UG/PG, Jobs, and Practical.
        """
        seed_skills = [
            SkillNode(skill_id="math.algebra.quadratics", name="Quadratic Equations & Roots", domain="academic", curriculum_tags=["CBSE", "ICSE", "Common Core"], prerequisite_skill_ids=[], bloom_level="apply", status=ContentStatus.APPROVED, approved_by="system_seed"),
            SkillNode(skill_id="math.calc.limits", name="Limits & Continuity", domain="academic", curriculum_tags=["CBSE", "IB", "AP"], prerequisite_skill_ids=["math.algebra.quadratics"], bloom_level="analyze", status=ContentStatus.APPROVED, approved_by="system_seed"),
            SkillNode(skill_id="math.calc.derivatives", name="Derivatives & Applications", domain="academic", curriculum_tags=["CBSE", "IB", "AP", "Undergraduate"], prerequisite_skill_ids=["math.calc.limits"], bloom_level="apply", status=ContentStatus.APPROVED, approved_by="system_seed"),
            SkillNode(skill_id="chem.stoich.mole_concept", name="Mole Concept & Stoichiometry", domain="academic", curriculum_tags=["ICSE", "CBSE", "IB"], prerequisite_skill_ids=[], bloom_level="apply", status=ContentStatus.APPROVED, approved_by="system_seed"),
            SkillNode(skill_id="phys.mechanics.kinematics", name="Kinematics & Motion Graphs", domain="academic", curriculum_tags=["CBSE", "IB", "Common Core"], prerequisite_skill_ids=["math.algebra.quadratics"], bloom_level="apply", status=ContentStatus.APPROVED, approved_by="system_seed"),
            SkillNode(skill_id="cs.python.control_flow", name="Python Control Flow & Functions", domain="practical", curriculum_tags=["CBSE", "Undergraduate", "Practical"], prerequisite_skill_ids=[], bloom_level="apply", status=ContentStatus.APPROVED, approved_by="system_seed"),
            SkillNode(skill_id="cs.dsa.complexity", name="Algorithmic Time & Space Complexity", domain="jobs", curriculum_tags=["Undergraduate", "Postgraduate", "Jobs"], prerequisite_skill_ids=["cs.python.control_flow"], bloom_level="analyze", status=ContentStatus.APPROVED, approved_by="system_seed"),
            SkillNode(skill_id="exam.sat.linear_systems", name="SAT Linear Equations & Systems", domain="academic", curriculum_tags=["SAT", "CBSE", "IB"], prerequisite_skill_ids=[], bloom_level="apply", status=ContentStatus.APPROVED, approved_by="system_seed"),
        ]
        for s in seed_skills:
            self._skills[s.skill_id] = s

        seed_objectives = [
            CurriculumObjective(objective_id="obj_cbse_10_math", curriculum="CBSE", grade="Grade 10", subject="Mathematics", unit="Algebra", title="Quadratic Equations & Discriminant Analysis", domain="academic", skill_ids=["math.algebra.quadratics"], status=ContentStatus.APPROVED, approved_by="system_seed"),
            CurriculumObjective(objective_id="obj_cbse_11_math", curriculum="CBSE", grade="Grade 11", subject="Mathematics", unit="Calculus", title="Limits, Continuity & First-Principle Derivatives", domain="academic", skill_ids=["math.calc.limits", "math.calc.derivatives"], status=ContentStatus.APPROVED, approved_by="system_seed"),
            CurriculumObjective(objective_id="obj_cbse_12_math", curriculum="CBSE", grade="Grade 12", subject="Mathematics", unit="Differential Calculus", title="Applications of Derivatives & Optimization", domain="academic", skill_ids=["math.calc.derivatives"], status=ContentStatus.APPROVED, approved_by="system_seed"),
            CurriculumObjective(objective_id="obj_icse_10_chem", curriculum="ICSE", grade="Grade 10", subject="Chemistry", unit="Stoichiometry", title="Mole Concept, Molarity & Balanced Equations", domain="academic", skill_ids=["chem.stoich.mole_concept"], status=ContentStatus.APPROVED, approved_by="system_seed"),
            CurriculumObjective(objective_id="obj_ib_11_phys", curriculum="IB", grade="Grade 11", subject="Physics", unit="Mechanics", title="1D/2D Kinematics & Vector Resolution", domain="academic", skill_ids=["phys.mechanics.kinematics"], status=ContentStatus.APPROVED, approved_by="system_seed"),
            CurriculumObjective(objective_id="obj_cc_10_math", curriculum="Common Core", grade="Grade 10", subject="Mathematics", unit="Algebra II", title="Quadratic Modeling & Roots", domain="academic", skill_ids=["math.algebra.quadratics"], status=ContentStatus.APPROVED, approved_by="system_seed"),
            CurriculumObjective(objective_id="obj_ug_cs", curriculum="General", grade="Undergraduate", subject="Computer Science", unit="Algorithms", title="Algorithmic Complexity & Data Structures", domain="academic", skill_ids=["cs.python.control_flow", "cs.dsa.complexity"], status=ContentStatus.APPROVED, approved_by="system_seed"),
            CurriculumObjective(objective_id="obj_pg_cs", curriculum="General", grade="Postgraduate", subject="Computer Science", unit="Systems & Algorithms", title="Asymptotic Analysis & Optimization", domain="academic", skill_ids=["cs.dsa.complexity"], status=ContentStatus.APPROVED, approved_by="system_seed"),
            CurriculumObjective(objective_id="obj_jobs_swe", curriculum="General", grade="General", subject="Computer Science", unit="Technical Prep", title="Software Engineering Technical Readiness", domain="jobs", skill_ids=["cs.python.control_flow", "cs.dsa.complexity"], status=ContentStatus.APPROVED, approved_by="system_seed"),
            CurriculumObjective(objective_id="obj_prac_py", curriculum="General", grade="General", subject="Computer Science", unit="Python Foundations", title="Applied Python Programming", domain="practical", skill_ids=["cs.python.control_flow"], status=ContentStatus.APPROVED, approved_by="system_seed"),
            CurriculumObjective(objective_id="obj_sat_math", curriculum="General", grade="General", subject="Mathematics", unit="SAT Math", title="SAT Heart of Algebra & Linear Systems", domain="academic", skill_ids=["exam.sat.linear_systems"], status=ContentStatus.APPROVED, approved_by="system_seed"),
        ]
        for o in seed_objectives:
            self._objectives[o.objective_id] = o

        seed_questions = [
            # Quadratics (CBSE 10 / Common Core 10)
            QuestionItem(question_id="q_quad_e1", skill_ids=["math.algebra.quadratics"], q_matrix={"math.algebra.quadratics": 1.0}, curriculum="CBSE", grade="Grade 10", subject="Mathematics", prompt="If the discriminant D = b^2 - 4ac of a quadratic equation is 0, the roots are:", options=["Real and equal", "Real and distinct", "Complex conjugates", "Undefined"], correct_answer="Real and equal", explanation="When b^2 - 4ac = 0, both roots equal -b/(2a).", distractor_error_codes={"Real and distinct": "discriminant_confusion", "Complex conjugates": "sign_error"}, difficulty_tier=DifficultyTier.EASY, status=ContentStatus.APPROVED, approved_by="system_seed"),
            QuestionItem(question_id="q_quad_m1", skill_ids=["math.algebra.quadratics"], q_matrix={"math.algebra.quadratics": 1.0}, curriculum="CBSE", grade="Grade 10", subject="Mathematics", prompt="Find the sum of roots of 2x^2 - 6x + 5 = 0.", options=["3", "-3", "5/2", "6"], correct_answer="3", explanation="Sum of roots = -b/a = 6/2 = 3.", distractor_error_codes={"-3": "sign_error", "5/2": "product_confusion"}, difficulty_tier=DifficultyTier.MEDIUM, status=ContentStatus.APPROVED, approved_by="system_seed"),
            QuestionItem(question_id="q_quad_h1", skill_ids=["math.algebra.quadratics"], q_matrix={"math.algebra.quadratics": 1.0}, curriculum="Common Core", grade="Grade 10", subject="Mathematics", prompt="For what value of k does x^2 + kx + 9 = 0 have exactly one real solution?", options=["6 or -6", "3 or -3", "9", "0"], correct_answer="6 or -6", explanation="D = k^2 - 36 = 0 => k = +/- 6.", distractor_error_codes={"3 or -3": "missing_factor_2"}, difficulty_tier=DifficultyTier.HARD, status=ContentStatus.APPROVED, approved_by="system_seed"),
            # Limits (CBSE 11)
            QuestionItem(question_id="q_lim_e1", skill_ids=["math.calc.limits"], q_matrix={"math.calc.limits": 1.0}, curriculum="CBSE", grade="Grade 11", subject="Mathematics", prompt="Evaluate lim(x -> 2) (x^2 - 4) / (x - 2).", options=["4", "0", "2", "Does not exist"], correct_answer="4", explanation="Factor (x-2)(x+2)/(x-2) = x+2 -> 4.", distractor_error_codes={"0": "direct_sub_0_over_0", "Does not exist": "hole_vs_asymptote"}, difficulty_tier=DifficultyTier.EASY, status=ContentStatus.APPROVED, approved_by="system_seed"),
            QuestionItem(question_id="q_lim_m1", skill_ids=["math.calc.limits"], q_matrix={"math.calc.limits": 1.0}, curriculum="CBSE", grade="Grade 11", subject="Mathematics", prompt="Evaluate lim(x -> 0) (sin 3x) / x.", options=["3", "1", "0", "1/3"], correct_answer="3", explanation="Multiply and divide by 3: 3 * lim(sin 3x / 3x) = 3.", distractor_error_codes={"1": "missing_chain_factor"}, difficulty_tier=DifficultyTier.MEDIUM, status=ContentStatus.APPROVED, approved_by="system_seed"),
            QuestionItem(question_id="q_lim_h1", skill_ids=["math.calc.limits"], q_matrix={"math.calc.limits": 1.0}, curriculum="CBSE", grade="Grade 11", subject="Mathematics", prompt="For f(x) = |x|/x, what is lim(x -> 0) f(x)?", options=["Does not exist", "1", "-1", "0"], correct_answer="Does not exist", explanation="Left-hand limit is -1 and right-hand limit is +1.", distractor_error_codes={"1": "ignored_left_limit"}, difficulty_tier=DifficultyTier.HARD, status=ContentStatus.APPROVED, approved_by="system_seed"),
            # Derivatives (CBSE 11/12)
            QuestionItem(question_id="q_der_e1", skill_ids=["math.calc.derivatives"], q_matrix={"math.calc.derivatives": 1.0}, curriculum="CBSE", grade="Grade 11", subject="Mathematics", prompt="What is d/dx (x^3 + 2x)?", options=["3x^2 + 2", "3x^2", "x^2 + 2", "3x^3 + 2"], correct_answer="3x^2 + 2", explanation="Power rule gives 3x^2 + 2.", distractor_error_codes={"3x^2": "dropped_linear_term", "x^2 + 2": "forgot_exponent_multiplier"}, difficulty_tier=DifficultyTier.EASY, content_version=2, status=ContentStatus.APPROVED, approved_by="system_seed"),
            QuestionItem(question_id="q_der_m1", skill_ids=["math.calc.derivatives"], q_matrix={"math.calc.derivatives": 1.0}, curriculum="CBSE", grade="Grade 12", subject="Mathematics", prompt="At a local maximum of a smooth function f(x), which holds?", options=["f'(x) = 0 and f''(x) < 0", "f'(x) = 0 and f''(x) > 0", "f'(x) > 0", "f''(x) = 0 always"], correct_answer="f'(x) = 0 and f''(x) < 0", explanation="Concave down stationary point indicates local maximum.", distractor_error_codes={"f'(x) = 0 and f''(x) > 0": "min_vs_max_concavity_swap"}, difficulty_tier=DifficultyTier.MEDIUM, content_version=2, status=ContentStatus.APPROVED, approved_by="system_seed"),
            # ICSE Chemistry
            QuestionItem(question_id="q_chem_e1", skill_ids=["chem.stoich.mole_concept"], q_matrix={"chem.stoich.mole_concept": 1.0}, curriculum="ICSE", grade="Grade 10", subject="Chemistry", prompt="How many moles are in 36 g of H2O (molar mass = 18 g/mol)?", options=["2 moles", "1 mole", "0.5 moles", "18 moles"], correct_answer="2 moles", explanation="n = mass / molar_mass = 36 / 18 = 2.", distractor_error_codes={"0.5 moles": "inverted_molar_mass_ratio"}, difficulty_tier=DifficultyTier.EASY, content_version=2, status=ContentStatus.APPROVED, approved_by="system_seed"),
            QuestionItem(question_id="q_chem_m1", skill_ids=["chem.stoich.mole_concept"], q_matrix={"chem.stoich.mole_concept": 1.0}, curriculum="ICSE", grade="Grade 10", subject="Chemistry", prompt="At STP, 1 mole of an ideal gas occupies approximately:", options=["22.4 L", "11.2 L", "44.8 L", "1.0 L"], correct_answer="22.4 L", explanation="Molar volume at STP is 22.4 L.", distractor_error_codes={"11.2 L": "halved_molar_volume"}, difficulty_tier=DifficultyTier.MEDIUM, content_version=2, status=ContentStatus.APPROVED, approved_by="system_seed"),
            # IB Physics
            QuestionItem(question_id="q_phys_e1", skill_ids=["phys.mechanics.kinematics"], q_matrix={"phys.mechanics.kinematics": 1.0}, curriculum="IB", grade="Grade 11", subject="Physics", prompt="The slope of a velocity-time graph represents:", options=["Acceleration", "Displacement", "Speed", "Jerk"], correct_answer="Acceleration", explanation="dv/dt is acceleration.", distractor_error_codes={"Displacement": "slope_vs_area_confusion"}, difficulty_tier=DifficultyTier.EASY, content_version=2, status=ContentStatus.APPROVED, approved_by="system_seed"),
            QuestionItem(question_id="q_phys_m1", skill_ids=["phys.mechanics.kinematics"], q_matrix={"phys.mechanics.kinematics": 1.0}, curriculum="IB", grade="Grade 11", subject="Physics", prompt="A ball starts from rest with uniform acceleration 4 m/s^2. Distance in 3 s is:", options=["18 m", "12 m", "36 m", "6 m"], correct_answer="18 m", explanation="s = 0.5 * a * t^2 = 0.5 * 4 * 9 = 18 m.", distractor_error_codes={"36 m": "forgot_half_factor", "12 m": "used_v_equals_at_as_distance"}, difficulty_tier=DifficultyTier.MEDIUM, content_version=2, status=ContentStatus.APPROVED, approved_by="system_seed"),
            # CS / Jobs / Practical
            QuestionItem(question_id="q_cs_e1", skill_ids=["cs.python.control_flow"], q_matrix={"cs.python.control_flow": 1.0}, curriculum="General", grade="General", subject="Computer Science", domain="practical", prompt="What does `range(1, 5)` yield in Python?", options=["1, 2, 3, 4", "1, 2, 3, 4, 5", "0, 1, 2, 3, 4", "2, 3, 4, 5"], correct_answer="1, 2, 3, 4", explanation="Python range stop value is exclusive.", distractor_error_codes={"1, 2, 3, 4, 5": "inclusive_stop_misconception"}, difficulty_tier=DifficultyTier.EASY, content_version=2, status=ContentStatus.APPROVED, approved_by="system_seed"),
            QuestionItem(question_id="q_cs_m1", skill_ids=["cs.dsa.complexity"], q_matrix={"cs.dsa.complexity": 1.0}, curriculum="General", grade="Undergraduate", subject="Computer Science", domain="jobs", prompt="What is the worst-case time complexity of Binary Search on a sorted array of size n?", options=["O(log n)", "O(n)", "O(n log n)", "O(1)"], correct_answer="O(log n)", explanation="Each comparison halves the search space.", distractor_error_codes={"O(n)": "confused_binary_with_linear_search"}, difficulty_tier=DifficultyTier.MEDIUM, content_version=2, status=ContentStatus.APPROVED, approved_by="system_seed"),
            # SAT Math
            QuestionItem(question_id="q_sat_e1", skill_ids=["exam.sat.linear_systems"], q_matrix={"exam.sat.linear_systems": 1.0}, curriculum="General", grade="General", subject="Mathematics", prompt="If 3x + 2 = 14, what is the value of 6x + 4?", options=["28", "4", "16", "24"], correct_answer="28", explanation="6x + 4 = 2(3x + 2) = 2(14) = 28.", distractor_error_codes={"4": "solved_for_x_instead_of_expression"}, difficulty_tier=DifficultyTier.EASY, content_version=2, status=ContentStatus.APPROVED, approved_by="system_seed"),
        ]
        for q in seed_questions:
            self._questions[q.question_id] = q

        # Load P1 active student journey expansion pack + enrich baseline skills
        from nali_p1_content_pack import BASELINE_SKILL_REMEDIATIONS, get_p1_content_pack
        for sid, steps in BASELINE_SKILL_REMEDIATIONS.items():
            if sid in self._skills:
                self._skills[sid].remediation_steps = list(steps)
                self._skills[sid].content_version = 2
        p1_skills, p1_objectives, p1_questions = get_p1_content_pack()
        for sk in p1_skills:
            self._skills[sk.skill_id] = sk
        for obj in p1_objectives:
            self._objectives[obj.objective_id] = obj
        for q in p1_questions:
            self._questions[q.question_id] = q

        # Load P3 curriculum coverage expansion & pool scaling pack
        from nali_p3_content_pack import get_p3_content_pack
        p3_skills, p3_objectives, p3_questions = get_p3_content_pack()
        for sk in p3_skills:
            self._skills[sk.skill_id] = sk
        for obj in p3_objectives:
            self._objectives[obj.objective_id] = obj
        for q in p3_questions:
            self._questions[q.question_id] = q

        # Load P7-C academic coverage expansion pack (IGCSE, ISC, Common Core, ACT, JEE, NEET, GRE, GMAT, UG Eng/Biz)
        from nali_p7c_content_pack import get_p7c_content_pack
        p7c_skills, p7c_objectives, p7c_questions = get_p7c_content_pack()
        for sk in p7c_skills:
            self._skills[sk.skill_id] = sk
        for obj in p7c_objectives:
            self._objectives[obj.objective_id] = obj
        for q in p7c_questions:
            self._questions[q.question_id] = q

    # ─── ONBOARDING & APPROVAL WORKFLOW ──────────────────────────────────────

    async def upsert_skill(self, skill: SkillNode) -> SkillNode:
        # Validate DAG acyclicity before saving
        adj: Dict[str, List[str]] = {sid: list(s.prerequisite_skill_ids) for sid, s in self._skills.items()}
        adj[skill.skill_id] = list(skill.prerequisite_skill_ids)
        if _has_cycle(adj):
            raise ValueError(f"Prerequisite cycle detected involving skill '{skill.skill_id}'")
        self._skills[skill.skill_id] = skill
        if self.db is not None:
            try:
                await self.db.nali_skill_graph.update_one(
                    {"skill_id": skill.skill_id},
                    {"$set": skill.model_dump()},
                    upsert=True,
                )
            except Exception as e:
                print(f"[NALIContentService DB Error] upsert_skill: {e}")
        return skill

    async def upsert_objective(self, obj: CurriculumObjective) -> CurriculumObjective:
        self._objectives[obj.objective_id] = obj
        if self.db is not None:
            try:
                await self.db.nali_curriculum_objectives.update_one(
                    {"objective_id": obj.objective_id},
                    {"$set": obj.model_dump()},
                    upsert=True,
                )
            except Exception as e:
                print(f"[NALIContentService DB Error] upsert_objective: {e}")
        return obj

    async def upsert_question(self, q: QuestionItem) -> QuestionItem:
        if not q.skill_ids:
            raise ValueError("QuestionItem must map to at least one skill_id")
        if not q.q_matrix:
            q.q_matrix = {sid: 1.0 for sid in q.skill_ids}
        self._questions[q.question_id] = q
        if self.db is not None:
            try:
                await self.db.nali_question_bank.update_one(
                    {"question_id": q.question_id},
                    {"$set": q.model_dump()},
                    upsert=True,
                )
            except Exception as e:
                print(f"[NALIContentService DB Error] upsert_question: {e}")
        return q

    async def approve_content(self, kind: str, item_id: str, admin_email: str) -> Dict[str, Any]:
        if kind == "objective" and item_id in self._objectives:
            obj = self._objectives[item_id]
            obj.status = ContentStatus.APPROVED
            obj.approved_by = admin_email
            obj.content_version += 1
            await self.upsert_objective(obj)
            return obj.model_dump()
        if kind == "skill" and item_id in self._skills:
            sk = self._skills[item_id]
            sk.status = ContentStatus.APPROVED
            sk.approved_by = admin_email
            sk.content_version += 1
            await self.upsert_skill(sk)
            return sk.model_dump()
        if kind == "question" and item_id in self._questions:
            q = self._questions[item_id]
            q.status = ContentStatus.APPROVED
            q.approved_by = admin_email
            q.content_version += 1
            await self.upsert_question(q)
            return q.model_dump()
        raise KeyError(f"{kind} '{item_id}' not found")

    # ─── LOOKUP & COVERAGE MONITORING ────────────────────────────────────────

    def find_matching_objectives(
        self,
        curriculum: str = "",
        grade: str = "",
        subject: str = "",
        domain: str = "academic",
        step_text: str = "",
    ) -> List[Dict[str, Any]]:
        import re
        c_low = (curriculum or "").strip().lower()
        g_low = (grade or "").strip().lower()
        s_low = (subject or "").strip().lower()
        d_low = (domain or "academic").strip().lower()
        txt = (step_text or "").lower()

        # Detect explicit entrance-exam targeting so exams stay strictly isolated
        requested_exam = ""
        if re.search(r"\bielts\b", txt):
            requested_exam = "ielts"
        elif re.search(r"\btoefl\b", txt):
            requested_exam = "toefl"
        elif re.search(r"\bsat\b", txt):
            requested_exam = "sat"

        if (
            not requested_exam
            and (not s_low or s_low == "general")
            and (not c_low or c_low == "general")
            and (not g_low or g_low == "general")
        ):
            return []

        exact: List[Dict[str, Any]] = []
        fallback: List[Dict[str, Any]] = []
        for obj in self._objectives.values():
            if obj.status != ContentStatus.APPROVED:
                continue
            if obj.domain.lower() != d_low and not (d_low == "academic" and obj.domain.lower() in ("academic", "school_k12")):
                continue

            is_exam_obj = any(sid.startswith("exam.") for sid in obj.skill_ids)
            if requested_exam:
                # Isolate to the requested exam only
                if not is_exam_obj:
                    continue
                obj_exam_match = any(sid.startswith(f"exam.{requested_exam}.") for sid in obj.skill_ids)
                if not obj_exam_match:
                    continue
                if s_low and s_low != "general" and obj.subject.lower() != s_low:
                    continue
                exact.append(obj.model_dump())
                continue

            # Non-exam queries must not pull exam-only objectives (e.g. SAT into CBSE 10 Math)
            if is_exam_obj:
                continue

            subj_ok = (not s_low or s_low == "general" or obj.subject.lower() == s_low)
            grade_ok = (not g_low or g_low == "general" or obj.grade.lower() in (g_low, "general"))
            curr_ok = (not c_low or c_low == "general" or obj.curriculum.lower() in (c_low, "general"))
            if subj_ok and grade_ok and curr_ok:
                exact.append(obj.model_dump())
            elif subj_ok and s_low and s_low != "general":
                fallback.append(obj.model_dump())
        return exact or fallback

    def get_questions_for_skills(
        self,
        skill_ids: List[str],
        curriculum: str = "",
        grade: str = "",
        exclude_ids: Optional[Set[str]] = None,
    ) -> List[QuestionItem]:
        excl = exclude_ids or set()
        target = set(skill_ids)
        c_low = (curriculum or "").strip().lower()
        g_low = (grade or "").strip().lower()
        matched: List[QuestionItem] = []
        for q in self._questions.values():
            if q.status != ContentStatus.APPROVED or q.question_id in excl:
                continue
            if target and not (target & set(q.skill_ids)):
                continue
            matched.append(q)
        # Prioritize curriculum + grade match
        matched.sort(
            key=lambda q: (
                0 if (c_low and q.curriculum.lower() == c_low) else 1,
                0 if (g_low and q.grade.lower() == g_low) else 1,
            )
        )
        return matched

    def get_prerequisite_ancestors(self, skill_id: str) -> List[str]:
        visited: List[str] = []
        stack = list(self._skills.get(skill_id, SkillNode(skill_id=skill_id, name=skill_id)).prerequisite_skill_ids)
        seen: Set[str] = set()
        while stack:
            cur = stack.pop(0)
            if cur in seen:
                continue
            seen.add(cur)
            visited.append(cur)
            if cur in self._skills:
                stack.extend(self._skills[cur].prerequisite_skill_ids)
        return visited

    def get_coverage_report(self) -> Dict[str, Any]:
        """Measures actual approved curriculum/grade/subject coverage without inflating claims."""
        matrix: Dict[str, Dict[str, Any]] = {}
        missing_questions: List[str] = []
        for obj in self._objectives.values():
            if obj.status != ContentStatus.APPROVED:
                continue
            key = f"{obj.curriculum}|{obj.grade}|{obj.subject}|{obj.domain}"
            entry = matrix.setdefault(
                key,
                {
                    "curriculum": obj.curriculum,
                    "grade": obj.grade,
                    "subject": obj.subject,
                    "domain": obj.domain,
                    "approved_objectives": 0,
                    "skills": set(),
                    "approved_questions": 0,
                },
            )
            entry["approved_objectives"] += 1
            entry["skills"].update(obj.skill_ids)

        rows: List[Dict[str, Any]] = []
        for entry in matrix.values():
            sk_set = entry["skills"]
            q_count = sum(
                1 for q in self._questions.values()
                if q.status == ContentStatus.APPROVED and (set(q.skill_ids) & sk_set)
            )
            for sid in sk_set:
                if not any(q.status == ContentStatus.APPROVED and sid in q.skill_ids for q in self._questions.values()):
                    if sid not in missing_questions:
                        missing_questions.append(sid)
            rows.append({
                "curriculum": entry["curriculum"],
                "grade": entry["grade"],
                "subject": entry["subject"],
                "domain": entry["domain"],
                "approved_objectives": entry["approved_objectives"],
                "approved_skills": len(sk_set),
                "approved_questions": q_count,
                "ready_for_diagnostics": q_count >= 1,
            })

        return {
            "total_approved_objectives": len([o for o in self._objectives.values() if o.status == ContentStatus.APPROVED]),
            "total_approved_skills": len([s for s in self._skills.values() if s.status == ContentStatus.APPROVED]),
            "total_approved_questions": len([q for q in self._questions.values() if q.status == ContentStatus.APPROVED]),
            "skills_missing_questions": missing_questions,
            "coverage_matrix": rows,
        }

    async def get_active_policy(self) -> NALIPolicyConfig:
        if self.db is not None:
            try:
                doc = await self.db.nali_policy_configs.find_one({"active": True})
                if doc:
                    doc.pop("_id", None)
                    self._policy = NALIPolicyConfig(**doc)
            except Exception:
                pass
        return self._policy

    async def save_policy(self, policy: NALIPolicyConfig) -> NALIPolicyConfig:
        self._policy = policy
        if self.db is not None:
            try:
                if policy.active:
                    await self.db.nali_policy_configs.update_many({}, {"$set": {"active": False}})
                await self.db.nali_policy_configs.update_one(
                    {"policy_version": policy.policy_version},
                    {"$set": policy.model_dump()},
                    upsert=True,
                )
            except Exception as e:
                print(f"[NALIContentService Policy Error] {e}")
        return policy


nali_content_service = NALIContentService()
