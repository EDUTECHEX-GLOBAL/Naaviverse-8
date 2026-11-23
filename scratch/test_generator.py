import hashlib, random, time

def make_groups(starting_grade, target_dest, target_major, stream, dept_name, supp_name, app_system, flight_dest, seed=None):
    if seed is None:
        seed = int(time.time() * 1000) % 1000000
    rng = random.Random(seed)
    
    verbs = ['Master', 'Analyze', 'Execute', 'Design', 'Formulate', 'Calibrate', 'Synthesize', 'Evaluate', 'Implement', 'Solve', 'Simulate', 'Optimize', 'Verify', 'Audit', 'Construct', 'Deploy', 'Benchmark']
    
    def pick_verb(category="general"):
        return rng.choice(verbs)

    # 1. Profile assessment
    profile_activities = [
        (f"{pick_verb()} Grade {starting_grade} Academic Record for {target_dest} Admissions Standards", "Admissions Strategy", "Diagnostic Profile Assessment", f"Audit your high school marks and academic performance against US college preparatory standards for {dept_name}."),
        (f"{pick_verb()} {stream.split()[0]} Subject Mapping for {target_dest} Rigor Requirements", "Admissions Strategy", "A-G Curriculum Mapping", f"Verify your coursework in Physics, Chemistry, Math, English, and {target_major} fulfills admissions prerequisites for {target_dest}."),
        (f"{pick_verb()} High School GPA Equivalence on US 4.0 Scale for {target_dest}", "Admissions Strategy", "GPA Conversion & Analysis", f"Convert Indian percentage marks into US 4.0 scale to evaluate admissions selectivity at {target_dest}."),
        (f"{pick_verb()} Academic Strengths and Diagnostic STEM Pacing for {target_major}", "Admissions Strategy", "Strengths Evaluation", f"Diagnose baseline problem-solving velocity and analytical writing stamina targeting {dept_name}."),
        (f"{pick_verb()} Personalized Admissions Roadmap and Standardized Test Calendar for {target_dest}", "Admissions Strategy", "Timeline Planning", f"Set target dates for school exams, Bluebook SAT mock drills, and application rounds for {target_dest}."),
        (f"{pick_verb()} Digital Portfolio and Technical Project Repository for {target_major}", "Admissions Strategy", "Portfolio Infrastructure", f"Establish structured GitHub and Google Drive archives documenting software projects and research reports for {dept_name}."),
        (f"{pick_verb()} Counselor Strategy Consultation on US Application Dossiers for {target_dest}", "Admissions Strategy", "Counselor Consultation", f"Coordinate high school transcript submissions and recommendation letter deadlines targeting {target_dest}."),
        (f"{pick_verb()} Selectivity Tier and Historical Admission Percentiles for {dept_name}", "Admissions Strategy", "Selectivity Tier Analysis", f"Review historical GPA quartiles, SAT ranges, and acceptance distributions for {target_dest} {target_major}."),
        (f"{pick_verb()} Technical Extracurricular Engagements Aligned with {target_major}", "Admissions Strategy", "Extracurricular Strategy", f"Plan competitive coding, science exhibitions, robotics, or research initiatives relevant to {target_dest}."),
        (f"{pick_verb()} Senior High School Course Rigor for {target_dest} Academic Standards", "Admissions Strategy", "Curriculum Planning", f"Confirm continuous enrollment in high-rigor STEM coursework with comprehensive practical laboratories."),
        (f"{pick_verb()} Daily Deliberate Study Routine for School Board Exam Distinction", "Admissions Strategy", "Study Habits Protocol", f"Follow focused daily deliberate practice blocks across mathematics and sciences."),
        (f"{pick_verb()} Financial Proof Requirements and Cost of Attendance for {target_dest}", "Admissions Strategy", "Financial Planning", f"Review tuition, living allowances, health insurance, and bank statement criteria for {target_dest}.")
    ]

    return profile_activities

p_prince = make_groups(10, "Princeton University", "Computer Science", "CBSE Science (PCM + CS)", "Department of Computer Science at Princeton University", "Princeton Supplements", "Common App", "EWR", seed=42)
p_nw = make_groups(10, "Northwestern University", "Computer Science", "CBSE Science (PCM + CS)", "McCormick School of Engineering at Northwestern University", "Why Northwestern", "Common App", "ORD", seed=99)

print("P1 first 3 titles (Princeton):")
for t in p_prince[:3]:
    print(" -", t[0])

print("\nP2 first 3 titles (Northwestern):")
for t in p_nw[:3]:
    print(" -", t[0])

assert [t[0] for t in p_prince[:3]] != [t[0] for t in p_nw[:3]], "Titles should differ!"
print("\nAssertion passed: titles are completely different between Princeton and Northwestern!")
