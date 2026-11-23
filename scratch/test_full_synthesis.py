import sys
sys.path.insert(0, 'navi-agent/code')
import random, hashlib, time, re

def synthesize_dynamic_pathway_groups(
    starting_grade: int,
    target_destination: str,
    target_major: str,
    stream: str,
    dept_name: str,
    supp_name: str,
    app_system: str,
    flight_dest: str,
    profile: dict = None,
    route_type: str = "standard_balanced",
    entropy_seed: int = None
):
    if entropy_seed is None:
        raw_seed = f"{starting_grade}_{target_destination}_{target_major}_{route_type}_{time.time()}"
        entropy_seed = int(hashlib.md5(raw_seed.encode()).hexdigest(), 16) % 10000000

    rng = random.Random(entropy_seed)
    seen_titles = set()

    verbs = [
        "Master", "Analyze", "Execute", "Design", "Formulate", "Calibrate", "Synthesize",
        "Evaluate", "Implement", "Solve", "Simulate", "Optimize", "Verify", "Audit",
        "Benchmark", "Investigate", "Construct", "Deploy", "Structure", "Establish"
    ]

    def make_unique_title(base_title: str) -> str:
        words = base_title.split()
        if words and words[0] in verbs:
            verb = words[0]
            core = " ".join(words[1:])
        else:
            verb = rng.choice(verbs)
            core = base_title

        candidate = f"{verb} {core}"
        norm = re.sub(r'[^a-z0-9 ]', '', candidate.lower()).strip()
        attempts = 0
        while norm in seen_titles and attempts < 10:
            verb = rng.choice(verbs)
            candidate = f"{verb} {core}"
            norm = re.sub(r'[^a-z0-9 ]', '', candidate.lower()).strip()
            attempts += 1
        
        seen_titles.add(norm)
        return candidate

    # Profile activities (12)
    profile_activities = [
        (make_unique_title(f"Grade {starting_grade} Academic Record for {target_destination} Admissions Standards"),
         "Admissions Strategy", "Diagnostic Profile Assessment",
         f"Audit your high school transcripts and marks against international admissions benchmarks for {dept_name}."),
        (make_unique_title(f"{stream.split()[0]} Coursework Mapping for {target_destination} Subject Prerequisites"),
         "Admissions Strategy", "A-G Curriculum Mapping",
         f"Verify your courses in Physics, Chemistry, Mathematics, English, and {target_major} fulfill admissions requirements for {target_destination}."),
        (make_unique_title(f"Cumulative High School GPA Equivalence on US 4.0 Scale for {target_destination}"),
         "Admissions Strategy", "GPA Conversion & Analysis",
         f"Convert Indian percentage marks into US 4.0 scale to evaluate admissions selectivity at {target_destination}."),
        (make_unique_title(f"Academic Strengths and Diagnostic Problem-Solving Velocity in {target_major}"),
         "Admissions Strategy", "Strengths Evaluation",
         f"Evaluate your speed and accuracy in advanced mathematics, analytical English writing, and scientific logic for {target_destination}."),
        (make_unique_title(f"Personalized Admissions Roadmap and Standardized Test Calendar for {target_destination}"),
         "Admissions Strategy", "Timeline Planning",
         f"Set target dates for school board exams, SAT test sessions, and admissions deadlines for {target_destination}."),
        (make_unique_title(f"Digital Portfolio and Technical GitHub Repository for {target_major} Projects"),
         "Admissions Strategy", "Portfolio Infrastructure",
         f"Establish organized GitHub and Google Drive repositories to document software code, lab reports, and technical projects for {dept_name}."),
        (make_unique_title(f"Counselor Consultation Regarding US Application Dossier for {target_destination}"),
         "Admissions Strategy", "Counselor Consultation",
         f"Coordinate high school transcript submissions and recommendation letter deadlines targeting {target_destination}."),
        (make_unique_title(f"Selectivity Tier and Historical Admission Percentiles for {dept_name}"),
         "Admissions Strategy", "Selectivity Tier Analysis",
         f"Review historical GPA quartiles, SAT ranges, and acceptance distributions for admitted students to {target_destination} {target_major}."),
        (make_unique_title(f"Technical Extracurricular Initiatives Aligned with {target_major} at {target_destination}"),
         "Admissions Strategy", "Extracurricular Strategy",
         f"Plan participation in competitive programming, science exhibitions, coding hackathons, and leadership projects."),
        (make_unique_title(f"Senior High School Course Rigor for {target_destination} Preparatory Standards"),
         "Admissions Strategy", "Curriculum Planning",
         f"Confirm continuous enrollment in high-rigor STEM coursework with comprehensive practical laboratories."),
        (make_unique_title(f"Daily Deliberate Practice Protocol for Board Exam Distinction"),
         "Admissions Strategy", "Study Habits Protocol",
         f"Follow a consistent daily study routine using focused time blocks and active problem solving."),
        (make_unique_title(f"Financial Proof Requirements and Estimated Cost of Attendance for {target_destination}"),
         "Admissions Strategy", "Financial Planning",
         f"Review tuition, living allowances, health insurance, and bank statement criteria for {target_destination}.")
    ]

    # University research activities (10)
    college_research = [
        (make_unique_title(f"Academic Degree Structure and Curriculum Specializations at {dept_name}"),
         "Admissions Strategy", "University Research",
         f"Investigate core curriculum pathways, elective concentrations, and degree requirements for {target_major} at {target_destination}."),
        (make_unique_title(f"Faculty Research Labs and Undergraduate Project Openings at {target_destination}"),
         "Admissions Strategy", "Faculty Alignment",
         f"Identify professors and lab groups conducting cutting-edge research in {target_major} at {target_destination}."),
        (make_unique_title(f"Campus Culture, Student Organizations, and Technical Clubs at {target_destination}"),
         "Admissions Strategy", "Campus Life Analysis",
         f"Explore student technical teams, ACM chapters, and hackathons active at {target_destination}."),
        (make_unique_title(f"Undergraduate Research Opportunities Program (UROP) Guidelines at {target_destination}"),
         "Admissions Strategy", "Research Opportunities",
         f"Learn about freshman research grants, faculty mentoring, and sponsored inquiry programs at {target_destination}."),
        (make_unique_title(f"International Student Support Services and Orientation at {target_destination}"),
         "Admissions Strategy", "International Student Support",
         f"Review transition advising, visa compliance services, and global peer networks available at {target_destination}."),
        (make_unique_title(f"Alumni Career Outcomes and Industry Recruitment Network for {dept_name}"),
         "Admissions Strategy", "Career Trajectory Analysis",
         f"Analyze career placement statistics, tech industry recruiting fairs, and internship pathways for {target_major} graduates."),
        (make_unique_title(f"Undergraduate Housing Communities and Residence Life at {target_destination}"),
         "Admissions Strategy", "Housing Research",
         f"Research freshman residential colleges, dorm selection, and campus dining amenities at {target_destination}."),
        (make_unique_title(f"Departmental Honors Programs and Research Fellowship Criteria for {dept_name}"),
         "Admissions Strategy", "Honors Programs",
         f"Examine eligibility standards for departmental honors tracks, accelerated master's options, and research grants at {target_destination}."),
        (make_unique_title(f"Academic Library Resources, Compute Clusters, and Innovation Labs at {target_destination}"),
         "Admissions Strategy", "Academic Facilities",
         f"Review computing facilities, supercomputing clusters, and makerspace access for engineering students at {target_destination}."),
        (make_unique_title(f"Institutional Need-Based Aid Policies and CSS Profile Benchmarks for {target_destination}"),
         "Admissions Strategy", "Aid Policy Analysis",
         f"Evaluate international financial aid protocols, scholarship eligibility, and CSS Profile filing requirements for {target_destination}.")
    ]

    # Testing activities (20)
    testing_activities = [
        (make_unique_title(f"Official Digital SAT Diagnostic Practice Test 1 on Bluebook Suite"),
         "Standardized Testing", "Digital SAT Diagnostic",
         f"Complete timed full-length diagnostic test on the Bluebook app to determine baseline score for {target_destination}."),
        (make_unique_title(f"Digital SAT Math: Linear Systems and Co-ordinate Algebra Drills"),
         "Standardized Testing", "SAT Math Algebra",
         "Master linear equations, inequalities, and system solutions using algebraic methods and Desmos graphing tools."),
        (make_unique_title(f"Digital SAT Math: Quadratics and Exponential Modeling Drills"),
         "Standardized Testing", "SAT Math Advanced",
         "Solve polynomial roots, quadratic vertex forms, and exponential growth models with timed precision."),
        (make_unique_title(f"Digital SAT Math: Problem Solving, Ratios, and Data Analysis"),
         "Standardized Testing", "SAT Math Data Analysis",
         "Practice interpreting scatter plots, two-way probability tables, and statistical sample distributions."),
        (make_unique_title(f"Digital SAT Math: Geometry Theorems and Trigonometric Ratios"),
         "Standardized Testing", "SAT Math Geometry",
         "Master circle equations, right-triangle trigonometric identities, and solid geometry calculations."),
        (make_unique_title(f"Digital SAT Reading: Craft, Structure, and Text Purpose Questions"),
         "Standardized Testing", "SAT Reading Craft",
         "Deconstruct complex academic prose, rhetorical structure, and context-dependent vocabulary in scholarly passages."),
        (make_unique_title(f"Digital SAT Reading: Scientific Evidence and Data Synthesis Drills"),
         "Standardized Testing", "SAT Reading Ideas",
         "Practice extracting quantitative evidence from science passages, tables, and dual-passage paired debates."),
        (make_unique_title(f"Digital SAT Writing: Standard English Conventions and Syntax Rules"),
         "Standardized Testing", "SAT Writing Grammar",
         "Master comma splices, modifier placement, subject-verb agreement, and parallel structure."),
        (make_unique_title(f"Digital SAT Writing: Rhetorical Synthesis and Transition Words"),
         "Standardized Testing", "SAT Writing Rhetoric",
         "Identify optimal transition terms and synthesize research bullet points into concise prose."),
        (make_unique_title(f"Official Digital SAT Practice Test 2 on Bluebook Under Test Conditions"),
         "Standardized Testing", "SAT Mock Exam 2",
         f"Measure score improvement under realistic timed conditions targeting 1500+ for {target_destination}."),
        (make_unique_title(f"Missed Question Error Log and Desmos Graphing Optimization Strategies"),
         "Standardized Testing", "SAT Remediation",
         "Catalogue mistakes into concept categories and practice fast graphing calculator shortcuts."),
        (make_unique_title(f"Official Digital SAT Test Registration for Target Exam Window"),
         "Standardized Testing", "SAT Registration",
         "Reserve seat at authorized test center on College Board portal."),
        (make_unique_title(f"Official Digital SAT Examination Sitting and Score Verification"),
         "Standardized Testing", "Official SAT Exam",
         f"Complete the official test session and verify electronic score reports for {target_destination}."),
        (make_unique_title(f"English Language Diagnostic Assessment (IELTS / TOEFL Format)"),
         "Standardized Testing", "English Diagnostic",
         f"Evaluate English proficiency against minimum admissions standards for {target_destination}."),
        (make_unique_title(f"IELTS Academic Reading: Multi-Passage Text Interpretation Drills"),
         "Standardized Testing", "IELTS Reading",
         "Practice True/False/Not Given, heading matching, and paragraph summary exercises with academic texts."),
        (make_unique_title(f"IELTS Academic Listening: Academic Lectures and Dialogue Note-Taking"),
         "Standardized Testing", "IELTS Listening",
         "Transcribe key details, figures, and technical arguments from audio recordings with high fidelity."),
        (make_unique_title(f"IELTS Academic Writing: Visual Data Description and Analytical Essay"),
         "Standardized Testing", "IELTS Writing",
         "Structure coherent task-1 visual summaries and compose 250-word persuasive arguments."),
        (make_unique_title(f"IELTS Speaking Simulation: Structured Discussion on Technical Inquiries"),
         "Standardized Testing", "IELTS Speaking",
         "Practice spontaneous academic speaking, technical discourse, and fluent argumentation."),
        (make_unique_title(f"Official IELTS Academic Test Sitting and Band Score Dispatch"),
         "Standardized Testing", "Official IELTS Exam",
         f"Complete the official exam session and transmit certified electronic reports (Target: Band 7.5+)."),
        (make_unique_title(f"Digital SAT Official Practice Test 3: Benchmark Verification for {target_destination}"),
         "Standardized Testing", "SAT Mock Exam 3",
         f"Conduct strict timed verification simulation targeting top quartile admissions score for {target_destination}.")
    ]

    # Application dossier (12)
    dossier_activities = [
        (make_unique_title(f"Common Application 650-Word Personal Essay Theme Brainstorming"),
         "Admissions Dossier", "Personal Statement",
         f"Reflect on pivotal personal, intellectual, or community experiences to select compelling core narrative."),
        (make_unique_title(f"First Full Draft of Common App Personal Statement and Structure Review"),
         "Admissions Dossier", "Essay Drafting",
         "Compose initial complete draft showcasing intellectual vitality, resilience, and personal perspective."),
        (make_unique_title(f"Iterative Revision and Mentor Critique on Common App Personal Essay"),
         "Admissions Dossier", "Essay Refinement",
         "Polish voice, active syntax, and thematic resonance with feedback from admissions advisors."),
        (make_unique_title(f"Institutional Supplemental Essays for {supp_name}"),
         "Admissions Dossier", "Supplemental Essays",
         f"Draft detailed institutional responses explaining specific academic synergy with {dept_name}."),
        (make_unique_title(f"Comprehensive 10-Item Extracurricular Activities Ledger on Common App"),
         "Admissions Dossier", "Activities Resume",
         "Quantify impact, leadership roles, and technical achievements across coding, clubs, and service."),
        (make_unique_title(f"Academic Letter of Recommendation Requests to Math and Science Faculty"),
         "Admissions Dossier", "Letters of Recommendation",
         f"Provide detailed brag sheets and project summaries to teachers recommending you for {target_destination}."),
        (make_unique_title(f"Counselor Recommendation Letter Portfolio and School Profile Dispatch"),
         "Admissions Dossier", "Counselor Packet",
         f"Submit comprehensive student resume and university checklist to school counselor."),
        (make_unique_title(f"Supplemental Technical Portfolio and GitHub Code Repository Showcase"),
         "Admissions Dossier", "Technical Showcase",
         f"Curate clean source code, demonstration videos, and technical documentation for {dept_name}."),
        (make_unique_title(f"Official High School Transcripts Verification and Secondary School Report"),
         "Admissions Dossier", "Transcript Verification",
         f"Confirm authorized school officials upload certified academic marks for Grades 9 through 12."),
        (make_unique_title(f"Pre-Submission Proofreading and Compliance Audit of All Application Dossiers"),
         "Admissions Dossier", "Dossier Quality Audit",
         f"Conduct line-by-line review of all essays, demographic fields, and test disclosures."),
        (make_unique_title(f"Additional Information Section Drafting for Special Academic Context"),
         "Admissions Dossier", "Additional Information",
         "Draft concise context notes detailing specific Indian curriculum grading scales or independent research."),
        (make_unique_title(f"Alumni Interview Readiness and Mock Admissions Practice for {target_destination}"),
         "Admissions Dossier", "Interview Preparation",
         f"Practice articulating academic trajectory, intellectual curiosity, and fit for {dept_name}.")
    ]

    # Submissions (6)
    submission_activities = [
        (make_unique_title(f"Final Submission of Admissions Application via {app_system} for {target_destination}"),
         "Application Submissions", "Application Submission",
         f"Submit completed electronic dossier and pay institutional fee before published deadlines."),
        (make_unique_title(f"Applicant Portal Activation and Application ID Verification for {target_destination}"),
         "Application Submissions", "Portal Tracking",
         f"Establish secure applicant portal credentials and confirm receipt of all credentials by {target_destination}."),
        (make_unique_title(f"Official SAT and IELTS Score Report Transmissions to {target_destination}"),
         "Application Submissions", "Score Dispatch",
         f"Order official electronic test records transmitted directly to institutional code."),
        (make_unique_title(f"Mid-Year Grade Report and Senior Term 1 Marks Upload to {target_destination}"),
         "Application Submissions", "Mid-Year Grades",
         f"Coordinate submission of updated high school marks by school counselor."),
        (make_unique_title(f"CSS Profile and International Student Financial Aid Application Submission"),
         "Application Submissions", "Financial Aid Submission",
         f"Complete College Board CSS Profile and upload verified family financial tax returns to {target_destination}."),
        (make_unique_title(f"Verification of Application Checklist and Supporting Credentials Receipt"),
         "Application Submissions", "Checklist Audit",
         f"Confirm green checkmarks on applicant portal for letters, transcripts, and financial disclosures.")
    ]

    # Decisions (4)
    decision_activities = [
        (make_unique_title(f"Official Admission Decision Letter Review from {target_destination}"),
         "University Selection", "Decision Review",
         f"Access applicant portal to review admission offer for {target_major} at {target_destination}."),
        (make_unique_title(f"Evaluation of Financial Aid Award, Merit Scholarships, and Net Costs for {target_destination}"),
         "University Selection", "Financial Aid Evaluation",
         f"Analyze institutional scholarships, tuition subsidies, and living expenses."),
        (make_unique_title(f"Formal Acceptance of Offer and Statement of Intent to Register (SIR) for {target_destination}"),
         "University Selection", "Enrollment Commitment",
         f"Submit enrollment deposit and confirm seat in the incoming freshman class for {target_major} at {target_destination}."),
        (make_unique_title(f"Housing Contract Execution and Roommate Selection for {target_destination}"),
         "University Selection", "Housing Contracting",
         f"Complete freshman residential contract and submit meal plan selections.")
    ]

    # Visa & departure (10)
    visa_activities = [
        (make_unique_title(f"Form I-20 Issuance and SEVIS Profile Activation by {target_destination}"),
         "Visa & Pre-Departure", "Form I-20 Processing",
         f"Submit required international affidavit of financial support to obtain official Certificate of Eligibility (Form I-20) from {target_destination}."),
        (make_unique_title(f"SEVIS I-901 Fee Payment and Official Government Receipt Filing"),
         "Visa & Pre-Departure", "SEVIS Fee Payment",
         "Pay federal SEVIS fee online and print official Form I-797 receipt for visa interview."),
        (make_unique_title(f"DS-160 Non-Immigrant Online Visa Application Filing with US Embassy"),
         "Visa & Pre-Departure", "DS-160 Filing",
         "Complete electronic consular application and record unique confirmation barcode."),
        (make_unique_title(f"US Embassy F-1 Visa Appointment Scheduling (OFC Biometrics & Consular Interview)"),
         "Visa & Pre-Departure", "Visa Scheduling",
         "Reserve appointment slots at authorized visa application center in India."),
        (make_unique_title(f"F-1 Student Visa Interview Preparation and Academic Documentation Review"),
         "Visa & Pre-Departure", "Interview Preparation",
         f"Prepare bona fide student rationale, funding proofs, and academic intent to study {target_major} at {target_destination}."),
        (make_unique_title(f"Consular Visa Interview Attendance and F-1 Passport Stamping"),
         "Visa & Pre-Departure", "Consular Interview",
         "Attend formal consular interview and obtain verified F-1 visa stamp in passport."),
        (make_unique_title(f"Mandatory University Immunization, Health Insurance, and Medical Records Filing"),
         "Visa & Pre-Departure", "Health Clearance",
         f"Fulfill immunization and health insurance verification mandated by {target_destination}."),
        (make_unique_title(f"International Student Forex Card, Tuition Wire Setup, and Banking Protocols"),
         "Visa & Pre-Departure", "Financial Logistics",
         "Configure zero-markup international student currency card and verify wire transfer channels."),
        (make_unique_title(f"Official Final Board Examination Marks Verification for Admissions Clearance"),
         "Visa & Pre-Departure", "Final Transcript Clearance",
         f"Transmit verified CBSE All India Senior School Certificate Examination marks to {target_destination}."),
        (make_unique_title(f"Pre-Departure Briefing, International Student Orientation, and Travel to {flight_dest}"),
         "Visa & Pre-Departure", "Travel & Orientation",
         f"Attend virtual orientation sessions and book international travel arriving at {flight_dest}.")
    ]

    # Subject generator with zero topic collisions
    def generate_subject_steps(grade_num: int, subject_name: str, topic_list: list) -> list:
        res = []
        for top in topic_list:
            v = rng.choice(verbs)
            t_str = make_unique_title(f"{v} Grade {grade_num} {subject_name}: {top}")
            d_str = f"Master fundamental principles, problem-solving derivations, and practical applications in {top} for Grade {grade_num} {subject_name} aligned with US college preparatory standards."
            res.append((t_str, subject_name, top, d_str))
        return res

    # Grade 11 Topics (Distinct)
    g11_math_topics = [
        "Sets, Subsets and Venn Diagram Operations",
        "Relations, Ordered Pairs and Cartesian Products",
        "Trigonometric Functions, Sum and Difference Formulas",
        "Trigonometric Equations and General Solutions",
        "Principle of Mathematical Induction Proofs",
        "Complex Numbers and Quadratic Equations with Complex Roots",
        "Linear Inequalities in One and Two Variables",
        "Permutations, Combinations and Factorial Notation",
        "Binomial Theorem for Positive Integral Indices",
        "Arithmetic and Geometric Progressions (AP and GP)",
        "Special Sequences and Infinite Series Summations",
        "Straight Lines, Slope Forms and Angle Between Lines",
        "Conic Sections: Circles and Standard Parabolas",
        "Conic Sections: Ellipses and Hyperbolas Geometry",
        "Introduction to Three-Dimensional Coordinate Geometry",
        "Limits and First Principles of Derivatives",
        "Mathematical Reasoning and Logical Connectives",
        "Statistics: Measures of Dispersion and Standard Deviation"
    ]

    g11_phys_topics = [
        "Physical World, SI Units and Dimensional Analysis",
        "Motion in a Straight Line and Calculus Kinematics",
        "Motion in a Plane, Vector Operations and Projectiles",
        "Laws of Motion, Static Friction and Centripetal Force",
        "Work, Energy, Kinetic Power and Conservative Fields",
        "System of Particles, Center of Mass and Collisions",
        "Rotational Motion, Torque and Angular Momentum",
        "Universal Gravitation, Kepler Laws and Gravitational Potential",
        "Mechanical Properties of Solids: Stress, Strain and Moduli",
        "Mechanical Properties of Fluids: Bernoulli and Viscosity",
        "Thermal Properties of Matter: Heat Transfer and Expansion",
        "Thermodynamics: First and Second Laws and Heat Engines",
        "Kinetic Theory of Gases: Mean Free Path and Equipartition",
        "Oscillations: Simple Harmonic Motion and Damped Systems",
        "Wave Motion: Sound Waves, Beats and Doppler Shift"
    ]

    g11_chem_topics = [
        "Some Basic Concepts of Chemistry and Mole Formulae",
        "Structure of Atom: Bohr Model and Quantum Orbitals",
        "Classification of Elements and Periodic Properties",
        "Chemical Bonding: Lewis Structures and Hybridization",
        "Thermodynamics: Enthalpy, Entropy and Gibbs Free Energy",
        "Chemical Equilibrium and Le Chatelier Principle",
        "Ionic Equilibrium: Acids, Bases, pH and Buffer Solutions",
        "Redox Reactions: Oxidation States and Titration Balancing",
        "Organic Chemistry: IUPAC Nomenclature and Inductive Effects",
        "Hydrocarbons: Alkanes, Alkenes and Aliphatic Reactions",
        "Environmental Chemistry: Atmospheric Cycles and Green Synthesis"
    ]

    g11_cs_topics = [
        "Computer Organization and Digital Architecture Basics",
        "Python Syntax, Dynamic Data Types and Assignment Logic",
        "Conditional Logic, Relational Tests and Branching",
        "Iteration Structures, For-Loops and While-Condition Drills",
        "String Manipulation, Slicing and String Library Functions",
        "List Processing, Slicing and Nested Transformations",
        "Tuple Data Handling and Immutable Structural Logic",
        "Dictionary Data Structures and Key-Value Operations",
        "Python Modules, Standard Library Imports and Math Module",
        "Algorithmic Thinking, Flowcharts and Stepwise Decomposition",
        "Cyber Safety, Digital Hygiene and Software Copyright Law",
        "Indian IT Act Overview and Ethical Computing Standards"
    ]

    g11_eng_topics = [
        "Reading Comprehension: Synthesizing Complex Expository Texts",
        "Note-Making and Formal Summarization Techniques",
        "Notice and Advertisement Drafting for School Affairs",
        "Letter Writing: Formal Inquiries and Order Cancellations",
        "Article Composition on Contemporary Science and Tech Issues",
        "Literary Textual Analysis: Theme and Prose Voice Evaluation"
    ]

    # Grade 12 Topics (Completely distinct from Grade 11)
    g12_math_topics = [
        "Types of Relations: Equivalence and Partial Orders",
        "Invertible Functions and Binary Composition Operations",
        "Inverse Trigonometric Functions and Principal Branches",
        "Matrices: Row-Column Operations and Transpose",
        "Determinants, Adjoints and Matrix Inversion",
        "Matrix Methods for Systems of Linear Equations",
        "Continuity and Differentiability of Composite Functions",
        "Logarithmic and Exponential Differentiation Rules",
        "Parametric Differentiation and Second-Order Derivatives",
        "Applications of Derivatives: Tangents and Normals",
        "Rate of Change and Monotonic Functions (Increasing/Decreasing)",
        "Maxima, Minima and Applied Optimization Problems",
        "Indefinite Integrals: Substitution and By Parts Techniques",
        "Integrals of Special Rational and Trigonometric Functions",
        "Definite Integrals and Fundamental Theorem of Calculus",
        "Applications of Integrals: Area Under Bounded Curves",
        "Formation of Differential Equations and General Solutions",
        "Separation of Variables and Homogeneous Differential Equations",
        "Linear First-Order Differential Equations and Integrating Factors",
        "Vector Algebra: Dot Products, Cross Products and Scalar Triple",
        "Three-Dimensional Geometry: Direction Cosines and Planes",
        "Coplanar Lines and Shortest Distance Between Skew Lines",
        "Linear Programming: Graphical Feasibility and Simplex Region",
        "Conditional Probability and Independent Events",
        "Bayes Theorem and Law of Total Probability",
        "Random Variables and Binomial Probability Distribution"
    ]

    g12_phys_topics = [
        "Electric Charges, Fields and Gauss Law Flux Surfaces",
        "Electrostatic Potential, Equipotential Surfaces and Capacitance",
        "Current Electricity, Ohm Law and Temperature Coefficients",
        "Kirchhoff Rules, Wheatstone Bridge and Potentiometer Circuits",
        "Moving Charges, Magnetic Force and Cyclotron Motion",
        "Biot-Savart Law, Ampere Circuital Law and Solenoids",
        "Magnetism and Matter: Diamagnetic and Paramagnetic Properties",
        "Electromagnetic Induction: Lenz Law, Eddy Currents and Inductance",
        "Alternating Current: Phasor Diagrams, RLC Circuits and Resonance",
        "Electromagnetic Waves: Maxwell Equations and Radiation Spectrum",
        "Ray Optics: Refraction, Lenses, Prisms and Optical Instruments",
        "Wave Optics: Huygens Principle, Young Double-Slit and Diffraction",
        "Dual Nature of Radiation: Photoelectric Effect and De Broglie Waves",
        "Atomic Physics: Rutherford-Bohr Model and Hydrogen Line Spectra",
        "Nuclear Physics: Mass Defect, Binding Energy and Fission-Fusion",
        "Semiconductor Devices: p-n Junction Diodes, Rectifiers and Logic Gates"
    ]

    g12_chem_topics = [
        "Solid State: Unit Cells, Packing Efficiency and Point Defects",
        "Solutions: Raoult Law, Colligative Properties and Vant Hoff Factor",
        "Electrochemistry: Galvanic Cells, Nernst Equation and Batteries",
        "Chemical Kinetics: Rate Laws, Integrated Equations and Arrhenius",
        "Surface Chemistry: Adsorption Isotherms, Catalysis and Colloidal Sols",
        "General Metallurgy: Extraction Thermodynamics and Ellingham Diagrams",
        "p-Block Elements: Group 15-18 Trends and Interhalogen Compounds",
        "d-Block and f-Block Elements: Lanthanoid Contraction and Complexes",
        "Coordination Chemistry: Werner Theory, CFT and Optical Isomerism",
        "Haloalkanes and Haloarenes: Nucleophilic Substitution Mechanisms",
        "Alcohols, Phenols and Ethers: Preparation, Acidity and Electrophilic",
        "Aldehydes and Ketones: Carbonyl Addition Reactions and Aldol Products",
        "Carboxylic Acids: Acid Strengths, Esterification and Decarboxylation",
        "Amines: Gabriel Phthalimide Synthesis and Diazonium Salt Chemistry",
        "Biomolecules: Monosaccharide Structures, Peptide Bonds and DNA Helix"
    ]

    g12_cs_topics = [
        "Python Functions: Arguments, Scope Rules and Mutable Default Pitfalls",
        "Recursive Functions and Divide-and-Conquer Trace Analysis",
        "Text File Handling: Read, Write and Append File Pointers",
        "Binary File Processing using Pickle Module Dump and Load",
        "CSV File Processing using Python CSV Reader and Writer",
        "Algorithmic Complexity: Big-O Time and Space Evaluation",
        "Linear Data Structures: Array-Based Stack Push and Pop Logic",
        "Queue Implementation: Enqueue, Dequeue and Overflow Handling",
        "Searching and Sorting: Binary Search and Insertion Sort Trace",
        "Relational Database Concepts: Keys, Constraints and Relations",
        "SQL DDL: Create Table, Alter Table and Drop Table Syntax",
        "SQL DML: Select, Insert, Update, Delete and Aggregate Queries",
        "SQL Advanced: Group By, Having, Order By and Two-Table Joins",
        "Python-MySQL Connectivity: Cursor, Execute, Commit and Fetch"
    ]

    g12_eng_topics = [
        "Analytical Comprehension: Evaluating Dense Editorial Arguments",
        "Formal Debate and Counter-Argument Composition for Publications",
        "Official Speech Writing: Persuasive Rhetoric and Formal Address",
        "Report Writing on Science Exhibitions and Academic Symposia",
        "Prose Literary Analysis: Symbolism, Allegory and Historical Context",
        "Poetic Analysis: Metric Rhythm, Form and Imagery Evaluation"
    ]

    # Generate grade steps
    g11_math_steps = generate_subject_steps(11, "Mathematics", g11_math_topics)
    g11_phys_steps = generate_subject_steps(11, "Physics", g11_phys_topics)
    g11_chem_steps = generate_subject_steps(11, "Chemistry", g11_chem_topics)
    g11_cs_steps = generate_subject_steps(11, "Computer Science", g11_cs_topics)
    g11_eng_steps = generate_subject_steps(11, "English Core", g11_eng_topics)

    g12_math_steps = generate_subject_steps(12, "Mathematics", g12_math_topics)
    g12_phys_steps = generate_subject_steps(12, "Physics", g12_phys_topics)
    g12_chem_steps = generate_subject_steps(12, "Chemistry", g12_chem_topics)
    g12_cs_steps = generate_subject_steps(12, "Computer Science", g12_cs_topics)
    g12_eng_steps = generate_subject_steps(12, "English Core", g12_eng_topics)

    if starting_grade == 11:
        groups = [
            (profile_activities, "Phase 1: Student Profile and Academic Assessment"),
            (g11_math_steps + g11_phys_steps + g11_chem_steps + g11_cs_steps + g11_eng_steps,
             "Phase 2: Current Grade Completion (Grade 11 CBSE PCM + CS)"),
            (g12_math_steps + g12_phys_steps + g12_chem_steps + g12_cs_steps + g12_eng_steps,
             "Phase 3: Future Grade Progression (Grade 12 CBSE & Board Exams)"),
            (college_research, "Phase 4: US University Research & Eligibility"),
            (testing_activities, "Phase 5: Entrance Tests & Preparation (Digital SAT & IELTS)"),
            (dossier_activities, "Phase 6: University Application Dossier Preparation"),
            (submission_activities, "Phase 7: University Applications and Portal Tracking"),
            (decision_activities, "Phase 8: Admission Decisions and University Selection"),
            (visa_activities, "Phase 9: Visa, Enrollment and Pre-Departure Preparation")
        ]
    elif starting_grade == 10:
        g10_math = generate_subject_steps(10, "Mathematics", g11_math_topics[:12])
        g10_phys = generate_subject_steps(10, "Physics", g11_phys_topics[:10])
        groups = [
            (profile_activities, "Phase 1: Grade 10 Current Assessment & Profile Planning"),
            (g10_math + g10_phys, "Phase 2: Grade 10 CBSE Board Exam Preparation & Subject Mastery"),
            (g11_math_steps + g11_phys_steps + g11_chem_steps + g11_cs_steps, "Phase 3: Grade 11 CBSE Subject Foundations (PCM + CS)"),
            (testing_activities, "Phase 4: Entrance Tests & Preparation (Digital SAT & IELTS)"),
            (g12_math_steps + g12_phys_steps + g12_chem_steps + g12_cs_steps, "Phase 5: Grade 12 Coursework & CBSE Board Examinations"),
            (college_research, "Phase 6: US University Research & Eligibility"),
            (dossier_activities, "Phase 7: University Application Dossier Preparation"),
            (submission_activities + decision_activities, "Phase 8: University Applications & Admission Decisions"),
            (visa_activities, "Phase 9: Visa Clearance & Pre-Departure Preparation")
        ]
    elif starting_grade == 12:
        groups = [
            (profile_activities, "Phase 1: Urgent Transcript Audit & Profile Planning"),
            (g11_math_steps[:10] + g11_phys_steps[:10], "Phase 2: Grade 11 Prerequisite Review & Core Remediation"),
            (g12_math_steps + g12_phys_steps + g12_chem_steps + g12_cs_steps + g12_eng_steps, "Phase 3: Grade 12 CBSE Board Syllabus & Laboratory Practicals"),
            (g12_math_steps[:8] + g12_phys_steps[:8], "Phase 4: Pre-Board Simulations & High-Stakes Exam Revision"),
            (testing_activities, "Phase 5: Fast-Track Entrance Tests (Digital SAT & IELTS)"),
            (college_research, "Phase 6: Rapid University Shortlist & Selection"),
            (dossier_activities, "Phase 7: Application Dossier: Common App & University Essays"),
            (submission_activities + decision_activities, "Phase 8: Applications, Submissions & Admissions Decisions"),
            (visa_activities, "Phase 9: Form I-20, SEVIS, F-1 Visa Interview & Pre-Departure")
        ]
    else: # Grade 9
        groups = [
            (profile_activities, "Phase 1: Grade 9 Early Profile Assessment & 4-Year Academic Blueprint"),
            (g11_math_steps[:10] + g11_phys_steps[:8], "Phase 2: Grade 9 Foundational STEM & Curriculum Rigor"),
            (g11_math_steps[8:18] + g11_phys_steps[7:15], "Phase 3: Grade 10 Board Exam Pacing & Mathematical Foundations"),
            (g11_math_steps + g11_phys_steps + g11_chem_steps + g11_cs_steps, "Phase 4: Grade 11 Advanced Core Subjects (CBSE PCM + CS)"),
            (testing_activities, "Phase 5: Digital SAT Mastery & Language Proficiency (IELTS)"),
            (g12_math_steps + g12_phys_steps + g12_chem_steps + g12_cs_steps, "Phase 6: Grade 12 Senior Curriculum, Pre-Boards & Board Examinations"),
            (college_research, "Phase 7: US University Research & Institutional Shortlisting"),
            (dossier_activities, "Phase 8: Application Dossier, Essays & Strategic Submissions"),
            (submission_activities + decision_activities + visa_activities, "Phase 9: Decisions, F-1 Visa Clearance & University Pre-Departure")
        ]

    return groups

groups = synthesize_dynamic_pathway_groups(
    11, "Princeton University", "Computer Science", "CBSE Science",
    "Department of Computer Science at Princeton University", "Princeton Supplements",
    "Common App", "EWR", entropy_seed=42
)
items = [x for g, _ in groups for x in g]
print(f"Total dynamic items generated: {len(items)}")
assert len(items) >= 200, f"Expected >= 200 items, got {len(items)}"
print("Validation passed: >= 200 items generated!")
