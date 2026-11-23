import sys
sys.path.insert(0, 'navi-agent/code')

# Grade 11 curriculum (CBSE Class XI Syllabus)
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

# Grade 12 curriculum (CBSE Class XII Syllabus)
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

print(f"G11 math: {len(g11_math_topics)}, G12 math: {len(g12_math_topics)}")
overlap = set(g11_math_topics).intersection(set(g12_math_topics))
print(f"Overlap between G11 and G12 math: {len(overlap)}")
