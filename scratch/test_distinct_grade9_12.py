import sys
sys.path.insert(0, 'navi-agent/code')
import random, re

# Grade 9 & 10 distinct topics
g9_math_topics = [
    "Number Systems and Real Number Operations",
    "Polynomials: Factor Theorem and Remainder Theorem",
    "Linear Equations in Two Variables and Cartesian Graphs",
    "Coordinate Geometry and Abscissa-Ordinate Plotting",
    "Introduction to Euclid Geometry and Postulates",
    "Lines, Parallel Transversals and Angle Theorems",
    "Triangles: Congruence Criteria (SAS, ASA, SSS, RHS)",
    "Quadrilaterals: Parallelogram Theorems and Mid-Point Rule",
    "Areas of Parallelograms and Triangles on Same Base",
    "Circles: Chords, Subtended Angles and Cyclic Quadrilaterals",
    "Geometric Constructions: Bisectors and Scale Triangles",
    "Heron Formula for Triangle Area Calculations",
    "Surface Areas and Volumes: Cylinders, Cones and Spheres",
    "Statistics: Frequency Polygons and Grouped Histograms",
    "Probability: Empirical Approach and Frequency Ratios"
]

g9_phys_topics = [
    "Motion: Distance, Displacement, Speed and Velocity",
    "Uniform and Non-Uniform Motion and Acceleration Graphs",
    "Equations of Motion by Graphical Method Derivations",
    "Force and Newton Laws of Motion: Inertia and Momentum",
    "Conservation of Momentum: Collision Dynamics",
    "Gravitation: Universal Law and Free Fall Acceleration",
    "Mass versus Weight and Thrust-Pressure Hydraulics",
    "Archimedes Principle and Relative Density Buoyancy",
    "Work, Kinetic Energy and Potential Energy Principles",
    "Law of Conservation of Energy and Power Calculations",
    "Sound: Production, Longitudinal Propagation and Speed",
    "Reflection of Sound: Echoes, Reverberation and Sonar"
]

g10_math_topics = [
    "Real Numbers: Fundamental Theorem of Arithmetic and Irrationality",
    "Polynomials: Zeros and Coefficient Relationships",
    "Pair of Linear Equations: Elimination and Substitution",
    "Quadratic Equations: Factorization and Quadratic Formula",
    "Arithmetic Progressions: nth Term and Sum of n Terms",
    "Triangles: Basic Proportionality Theorem and Similarity",
    "Coordinate Geometry: Distance Formula and Section Formula",
    "Introduction to Trigonometry: Ratios of Acute Angles",
    "Trigonometric Identities: Standard Proofs and Applications",
    "Applications of Trigonometry: Heights and Distances",
    "Circles: Tangents to a Circle and Length of Tangents",
    "Areas Related to Circles: Sectors and Segments",
    "Surface Areas and Volumes: Combination of Solids and Frustum",
    "Statistics: Mean, Median, Mode of Grouped Data",
    "Probability: Classical Theoretical Probability Models"
]

g10_phys_topics = [
    "Reflection of Light: Spherical Mirrors and Mirror Formula",
    "Refraction of Light: Snell Law and Refractive Index",
    "Refraction through Lenses: Lens Formula and Magnification",
    "Power of a Lens and Combination Lenses",
    "Human Eye and Colorful World: Defects of Vision",
    "Refraction through Prism and Atmospheric Dispersion",
    "Electricity: Electric Current, Potential Difference and Circuits",
    "Ohm Law: Resistance, Resistivity and Series-Parallel Circuits",
    "Heating Effect of Electric Current and Joule Law of Heating",
    "Electric Power and Commercial Electrical Energy Units",
    "Magnetic Effects of Current: Oersted Experiment and Field Lines",
    "Right Hand Thumb Rule and Solenoid Magnetic Field",
    "Force on Current-Carrying Conductor in Magnetic Field",
    "Electromagnetic Induction: Fleming Right-Hand Rule"
]

print(f"G9 math: {len(g9_math_topics)}, G10 math: {len(g10_math_topics)}")
print("Overlap G9 vs G10 math:", len(set(g9_math_topics).intersection(set(g10_math_topics))))
