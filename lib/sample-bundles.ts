import type { Bundle, BundleManifest, Diagram, Lesson } from "./types";

/** Typical 10-minute 720p educational video (~50 MB). */
const ORIGINAL_BYTES = 52428800;
const enc = new TextEncoder();

function diagram(id: string, caption: string, svg: string): Diagram {
  return { id, caption, svg, bytes: enc.encode(svg).length };
}

const SVG_OPEN = (label: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" role="img" aria-label="${label}" font-family="sans-serif" font-size="11">`;

interface SampleContent {
  ref: string;
  lesson: Lesson;
  diagrams: Diagram[];
}

// ---------------------------------------------------------------------------
// 1. Calculus
// ---------------------------------------------------------------------------
const calculus: SampleContent = {
  ref: "sample:calculus-derivatives",
  lesson: {
    id: "calculus-derivatives",
    title: "Calculus: Derivatives & Instantaneous Rate of Change",
    objectives: [
      "Explain a derivative as the limit of average rates of change.",
      "Interpret the derivative as the slope of a tangent line.",
      "Compute derivatives of polynomials with the power, constant-multiple and sum rules.",
      "Use derivatives to find speed, growth rates and maximum or minimum points.",
    ],
    sections: [
      {
        id: "rate-of-change",
        heading: "1. Average vs. instantaneous rate of change",
        markdown: `A car travels 100 km in 2 hours. Its **average speed** is 100 / 2 = 50 km/h. But the speedometer shows something different at each moment: 0 km/h at a red light, 80 km/h on the highway. That reading is the **instantaneous rate of change**.

For a function f(x), the average rate of change between x = a and x = a + h is the slope of the line through two points on the graph (a *secant line*):

    (f(a + h) - f(a)) / h

Example: let f(x) = x^2 and a = 3.

| h | (f(3+h) - f(3)) / h |
| --- | --- |
| 1 | (16 - 9) / 1 = 7 |
| 0.1 | (9.61 - 9) / 0.1 = 6.1 |
| 0.01 | (9.0601 - 9) / 0.01 = 6.01 |
| 0.001 | 6.001 |

As h shrinks, the values approach **6**. That number is the instantaneous rate of change of x^2 at x = 3.`,
        diagramIds: ["secant-to-tangent"],
      },
      {
        id: "definition",
        heading: "2. The derivative as a limit",
        markdown: `The **derivative** of f at x is defined as

    f'(x) = lim (h -> 0) of (f(x + h) - f(x)) / h

provided the limit exists. Other notations are dy/dx and df/dx.

**Worked example.** Find the derivative of f(x) = x^2.

1. Write the difference quotient: ((x + h)^2 - x^2) / h.
2. Expand: (x^2 + 2xh + h^2 - x^2) / h = (2xh + h^2) / h.
3. Cancel h: 2x + h.
4. Let h -> 0: f'(x) = **2x**.

Check: at x = 3 we get 2 * 3 = 6, matching the table in section 1.

**Geometric meaning.** As h -> 0 the secant line pivots into the **tangent line**, which touches the curve at one point and has slope f'(a). The tangent line at (a, f(a)) is

    y - f(a) = f'(a) (x - a)`,
        diagramIds: ["secant-to-tangent"],
      },
      {
        id: "rules",
        heading: "3. Rules that save work",
        markdown: `Computing limits every time is slow. These rules follow from the definition.

- **Constant rule:** d/dx (c) = 0.
- **Power rule:** d/dx (x^n) = n * x^(n-1).
- **Constant multiple:** d/dx (c * f) = c * f'.
- **Sum rule:** d/dx (f + g) = f' + g'.

**Example A.** f(x) = 5x^3 - 4x^2 + 7x - 9.
f'(x) = 5 * 3x^2 - 4 * 2x + 7 - 0 = 15x^2 - 8x + 7.

**Example B.** f(x) = sqrt(x) = x^(1/2).
f'(x) = (1/2) x^(-1/2) = 1 / (2 sqrt(x)).

**Example C.** f(x) = 1/x^2 = x^(-2).
f'(x) = -2 x^(-3) = -2 / x^3.

Common mistake: forgetting that the derivative of a constant is 0, or lowering the power without multiplying by the old exponent.`,
        diagramIds: [],
      },
      {
        id: "meaning",
        heading: "4. What the derivative tells you",
        markdown: `**Sign of f'(x)**

- f'(x) > 0: f is increasing (graph goes up, left to right).
- f'(x) < 0: f is decreasing.
- f'(x) = 0: the tangent is horizontal. This is a **critical point**, and often a maximum or minimum.

**Physics.** If s(t) is position, then velocity v(t) = s'(t) and acceleration a(t) = v'(t) = s''(t).

**Example.** A ball is thrown upward: s(t) = 20t - 5t^2 (metres, seconds).
- v(t) = 20 - 10t.
- Highest point when v = 0: t = 2 s.
- Maximum height: s(2) = 40 - 20 = 20 m.

**Optimization recipe**
1. Write the quantity to optimize as a function of one variable.
2. Differentiate and solve f'(x) = 0.
3. Check the endpoints or the sign change of f' to confirm a max or min.

**Economics, biology, chemistry.** Marginal cost, population growth rate and reaction rate are all derivatives with respect to quantity or time.`,
        diagramIds: ["derivative-sign"],
      },
    ],
    practice: [
      {
        question: "Use the power rule to differentiate f(x) = 4x^5 - 3x^2 + 8.",
        answer:
          "Step 1: Differentiate each term. 4x^5 -> 4 * 5x^4 = 20x^4.\nStep 2: -3x^2 -> -3 * 2x = -6x.\nStep 3: The constant 8 -> 0.\nAnswer: f'(x) = 20x^4 - 6x.",
      },
      {
        question: "Find the slope of the tangent line to y = x^2 + 3x at x = 2, and write the tangent line equation.",
        answer:
          "Step 1: dy/dx = 2x + 3.\nStep 2: At x = 2 the slope is 2(2) + 3 = 7.\nStep 3: The point is y(2) = 4 + 6 = 10, so (2, 10).\nStep 4: y - 10 = 7(x - 2), which gives y = 7x - 4.",
      },
      {
        question: "A particle has position s(t) = t^3 - 6t^2 + 9t (metres). When is it momentarily at rest?",
        answer:
          "Step 1: Velocity v(t) = s'(t) = 3t^2 - 12t + 9.\nStep 2: At rest means v = 0: 3(t^2 - 4t + 3) = 0.\nStep 3: Factor: 3(t - 1)(t - 3) = 0.\nAnswer: t = 1 s and t = 3 s.",
      },
      {
        question: "A farmer has 100 m of fence for a rectangular pen. What width maximizes the area?",
        answer:
          "Step 1: Let width = w, length = 50 - w (perimeter 2w + 2L = 100).\nStep 2: Area A(w) = w(50 - w) = 50w - w^2.\nStep 3: A'(w) = 50 - 2w = 0, so w = 25.\nStep 4: A' is positive for w < 25 and negative after, so this is a maximum.\nAnswer: 25 m by 25 m (a square), area 625 m^2.",
      },
    ],
    summary:
      "The derivative f'(x) is the limit of (f(x+h) - f(x))/h. It equals the slope of the tangent line and the instantaneous rate of change. The power, constant-multiple and sum rules let you differentiate polynomials quickly. Setting f'(x) = 0 locates candidate maxima and minima.",
  },
  diagrams: [
    diagram(
      "secant-to-tangent",
      "A secant line through two points becomes the tangent line as h shrinks.",
      `${SVG_OPEN("Secant line and tangent line on a curve")}<rect width="320" height="200" fill="#fff"/><line x1="30" y1="170" x2="300" y2="170" stroke="#333"/><line x1="30" y1="170" x2="30" y2="15" stroke="#333"/><path d="M40 165 Q150 150 290 25" fill="none" stroke="#1d4ed8" stroke-width="2.5"/><line x1="60" y1="175" x2="250" y2="70" stroke="#dc2626" stroke-width="1.5" stroke-dasharray="5 3"/><line x1="115" y1="155" x2="285" y2="95" stroke="#059669" stroke-width="2"/><circle cx="150" cy="140" r="4" fill="#111"/><circle cx="230" cy="90" r="4" fill="#dc2626"/><text x="140" y="160">(a, f(a))</text><text x="205" y="80" fill="#dc2626">(a+h, f(a+h))</text><text x="190" y="135" fill="#059669">tangent: slope f'(a)</text><text x="60" y="185" fill="#dc2626">secant: slope (f(a+h)-f(a))/h</text><text x="270" y="38" fill="#1d4ed8">f</text></svg>`,
    ),
    diagram(
      "derivative-sign",
      "Where f' is positive f rises, where f' is zero the curve flattens, where f' is negative f falls.",
      `${SVG_OPEN("Curve with maximum and sign of derivative")}<rect width="320" height="200" fill="#fff"/><line x1="20" y1="110" x2="300" y2="110" stroke="#999"/><path d="M25 100 Q100 -10 160 40 T295 150" fill="none" stroke="#1d4ed8" stroke-width="2.5"/><circle cx="130" cy="33" r="4" fill="#dc2626"/><line x1="100" y1="33" x2="165" y2="33" stroke="#dc2626"/><text x="105" y="22" fill="#dc2626">f'(x) = 0</text><text x="30" y="70" fill="#059669">f' &gt; 0 (rising)</text><text x="205" y="105" fill="#b91c1c">f' &lt; 0 (falling)</text><text x="95" y="190">maximum at the critical point</text></svg>`,
    ),
  ],
};

// ---------------------------------------------------------------------------
// 2. Algebra
// ---------------------------------------------------------------------------
const algebra: SampleContent = {
  ref: "sample:algebra-linear-equations",
  lesson: {
    id: "algebra-linear-equations",
    title: "Algebra: Linear Equations, Slope & Intercepts",
    objectives: [
      "Solve one-variable linear equations step by step.",
      "Compute the slope of a line from two points.",
      "Write and read equations in slope-intercept form y = mx + b.",
      "Find x- and y-intercepts and graph a line.",
    ],
    sections: [
      {
        id: "solving",
        heading: "1. Solving linear equations",
        markdown: `A **linear equation** in one variable has the form ax + b = c. The goal is to isolate x by doing the **same operation to both sides**.

**Order of work**
1. Remove parentheses (distribute).
2. Collect like terms on each side.
3. Add or subtract to get all x terms on one side.
4. Divide by the coefficient of x.
5. Check by substituting back.

**Example 1.** 3x + 5 = 20
- Subtract 5: 3x = 15
- Divide by 3: **x = 5**
- Check: 3(5) + 5 = 20. Correct.

**Example 2.** 2(x - 4) = 5x + 7
- Distribute: 2x - 8 = 5x + 7
- Subtract 2x: -8 = 3x + 7
- Subtract 7: -15 = 3x
- Divide by 3: **x = -5**

**Special cases.** If x cancels and you get a true statement (5 = 5), there are **infinitely many** solutions. If you get a false one (5 = 9), there is **no solution**.`,
        diagramIds: [],
      },
      {
        id: "slope",
        heading: "2. Slope: how steep is a line?",
        markdown: `**Slope** measures steepness as "rise over run". For two points (x1, y1) and (x2, y2):

    m = (y2 - y1) / (x2 - x1)

**Example.** Points (1, 2) and (4, 8): m = (8 - 2) / (4 - 1) = 6 / 3 = **2**. The line rises 2 units for each 1 unit to the right.

| Slope | Line direction |
| --- | --- |
| m > 0 | rises left to right |
| m < 0 | falls left to right |
| m = 0 | horizontal (y = constant) |
| undefined | vertical (x = constant) |

Slope is a **rate of change**. If a taxi costs 3 dollars per km, the slope of cost vs. distance is 3.

**Parallel lines** have equal slopes. **Perpendicular lines** have slopes whose product is -1 (for example 2 and -1/2).`,
        diagramIds: ["slope-triangle"],
      },
      {
        id: "forms",
        heading: "3. Slope-intercept form and intercepts",
        markdown: `The most useful form of a line is

    y = mx + b

- **m** is the slope.
- **b** is the **y-intercept**: the value of y when x = 0, where the line crosses the y-axis.

The **x-intercept** is where y = 0, found by solving 0 = mx + b, so x = -b / m.

**Example.** y = 2x - 6
- y-intercept: b = -6, the point (0, -6).
- x-intercept: 0 = 2x - 6, so x = 3, the point (3, 0).
- Slope: 2.

**Graphing recipe**: plot (0, b), then from there go up m and right 1 (or up the numerator and right the denominator of m), and draw the line through the points.

**Other forms**
- Point-slope: y - y1 = m(x - x1). Use when you know a point and the slope.
- Standard: Ax + By = C. Intercepts are easy: x = C/A when y = 0, y = C/B when x = 0.

**Example.** Line through (2, 5) with slope 3: y - 5 = 3(x - 2), so y = 3x - 1.`,
        diagramIds: ["line-intercepts"],
      },
      {
        id: "applications",
        heading: "4. Modelling with lines",
        markdown: `Many real situations have a **fixed amount plus a constant rate**.

A phone plan costs 10 dollars per month plus 2 dollars per GB. Cost C for g GB:

    C = 2g + 10

- Slope 2: the price per GB.
- Intercept 10: the cost with zero use.
- Budget of 30 dollars: 30 = 2g + 10, so g = 10 GB.

**Comparing two plans.** Plan B is C = 3g + 4. They cost the same when 2g + 10 = 3g + 4, so g = 6 GB. Below 6 GB plan B is cheaper, above it plan A is cheaper. On a graph, the solution is where the two lines **intersect**.`,
        diagramIds: [],
      },
    ],
    practice: [
      {
        question: "Solve 4x - 7 = 2x + 9.",
        answer:
          "Step 1: Subtract 2x from both sides: 2x - 7 = 9.\nStep 2: Add 7: 2x = 16.\nStep 3: Divide by 2: x = 8.\nCheck: 4(8) - 7 = 25 and 2(8) + 9 = 25.",
      },
      {
        question: "Find the slope of the line through (-2, 3) and (4, -9).",
        answer:
          "Step 1: m = (y2 - y1) / (x2 - x1) = (-9 - 3) / (4 - (-2)).\nStep 2: = -12 / 6.\nAnswer: m = -2 (the line falls 2 units for each unit to the right).",
      },
      {
        question: "Write y = mx + b for the line through (1, 5) and (3, 11), then give its intercepts.",
        answer:
          "Step 1: m = (11 - 5) / (3 - 1) = 3.\nStep 2: Use y = 3x + b with (1, 5): 5 = 3 + b, so b = 2.\nStep 3: Equation y = 3x + 2.\nStep 4: y-intercept (0, 2). x-intercept: 0 = 3x + 2, x = -2/3, so (-2/3, 0).",
      },
      {
        question: "A taxi charges 4 dollars plus 1.50 dollars per km. How far can you go with 25 dollars?",
        answer:
          "Step 1: Model C = 1.5d + 4.\nStep 2: Set 25 = 1.5d + 4.\nStep 3: 21 = 1.5d.\nStep 4: d = 14.\nAnswer: 14 km.",
      },
    ],
    summary:
      "Solve linear equations by applying the same operation to both sides. Slope is rise over run, m = (y2 - y1)/(x2 - x1). In y = mx + b, m is the slope and b is the y-intercept. Intercepts come from setting x = 0 or y = 0. Lines model a fixed cost plus a constant rate.",
  },
  diagrams: [
    diagram(
      "slope-triangle",
      "Slope is rise divided by run, shown as a right triangle under the line.",
      `${SVG_OPEN("Slope triangle on a line")}<rect width="320" height="200" fill="#fff"/><line x1="30" y1="170" x2="300" y2="170" stroke="#333"/><line x1="30" y1="170" x2="30" y2="15" stroke="#333"/><line x1="50" y1="165" x2="270" y2="35" stroke="#1d4ed8" stroke-width="2.5"/><polygon points="100,135 220,135 220,59" fill="#dbeafe" stroke="#1d4ed8" stroke-dasharray="4 3"/><circle cx="100" cy="135" r="4" fill="#111"/><circle cx="220" cy="59" r="4" fill="#111"/><text x="90" y="150">(x1, y1)</text><text x="225" y="55">(x2, y2)</text><text x="145" y="150" fill="#059669">run = x2 - x1</text><text x="226" y="100" fill="#dc2626">rise</text><text x="226" y="112" fill="#dc2626">y2 - y1</text><text x="60" y="30">m = rise / run</text></svg>`,
    ),
    diagram(
      "line-intercepts",
      "The line y = 2x - 6 crosses the axes at (3, 0) and (0, -6).",
      `${SVG_OPEN("Graph of y = 2x - 6 with intercepts")}<rect width="320" height="200" fill="#fff"/><line x1="20" y1="100" x2="300" y2="100" stroke="#333"/><line x1="130" y1="10" x2="130" y2="190" stroke="#333"/><line x1="115" y1="190" x2="190" y2="40" stroke="#1d4ed8" stroke-width="2.5"/><circle cx="130" cy="160" r="4" fill="#dc2626"/><circle cx="160" cy="100" r="4" fill="#059669"/><text x="138" y="165" fill="#dc2626">y-intercept (0, -6)</text><text x="168" y="92" fill="#059669">x-intercept (3, 0)</text><text x="196" y="40" fill="#1d4ed8">y = 2x - 6</text><text x="288" y="94">x</text><text x="136" y="18">y</text></svg>`,
    ),
  ],
};

// ---------------------------------------------------------------------------
// 3. Biology
// ---------------------------------------------------------------------------
const biology: SampleContent = {
  ref: "sample:biology-photosynthesis-atp",
  lesson: {
    id: "biology-photosynthesis-atp",
    title: "Biology: Photosynthesis & Cellular Energy (ATP)",
    objectives: [
      "Write the overall equation for photosynthesis and cellular respiration.",
      "Distinguish the light-dependent reactions from the Calvin cycle.",
      "Explain how ATP stores and releases energy.",
      "Describe how photosynthesis and respiration form a cycle of matter and energy.",
    ],
    sections: [
      {
        id: "overview",
        heading: "1. Energy for life",
        markdown: `Almost all life runs on energy that began as sunlight. **Photosynthesis** captures light energy and stores it in sugar. **Cellular respiration** releases that energy so cells can use it.

**Photosynthesis (in chloroplasts):**

    6 CO2 + 6 H2O + light energy -> C6H12O6 + 6 O2

**Cellular respiration (in mitochondria, plus the cytoplasm):**

    C6H12O6 + 6 O2 -> 6 CO2 + 6 H2O + energy (ATP)

The products of one process are the reactants of the other. Plants, algae and some bacteria are **autotrophs** (they make their own food). Animals and fungi are **heterotrophs** (they eat other organisms). Plants also respire: they use part of the sugar they make.`,
        diagramIds: ["energy-cycle"],
      },
      {
        id: "light-reactions",
        heading: "2. Stage 1: the light-dependent reactions",
        markdown: `**Where:** thylakoid membranes inside the chloroplast, which contain **chlorophyll**. Chlorophyll absorbs red and blue light and reflects green, so leaves look green.

**What happens**
1. Light excites electrons in photosystem II.
2. Water is split: 2 H2O -> 4 H+ + 4 e- + O2. This is the **source of the oxygen** we breathe.
3. Electrons move down an electron transport chain. The energy pumps H+ ions into the thylakoid space.
4. H+ flows back out through **ATP synthase**, which makes ATP from ADP and phosphate.
5. At photosystem I, electrons are re-energized and used to make **NADPH** from NADP+.

**Outputs:** ATP, NADPH and O2. These are short-term energy carriers; no sugar is made yet.`,
        diagramIds: [],
      },
      {
        id: "calvin",
        heading: "3. Stage 2: the Calvin cycle",
        markdown: `**Where:** the **stroma**, the fluid around the thylakoids. It does not need light directly, but it needs the ATP and NADPH from stage 1.

**Three phases**
1. **Carbon fixation.** The enzyme **RuBisCO** attaches CO2 to a 5-carbon sugar, RuBP.
2. **Reduction.** ATP and NADPH energy convert the product into G3P, a 3-carbon sugar.
3. **Regeneration.** Most G3P is rearranged, using more ATP, to rebuild RuBP so the cycle continues.

To make one glucose (6 carbons), the cycle runs **6 times**, fixing 6 CO2. It uses 18 ATP and 12 NADPH. G3P is also the starting material for starch, cellulose and other plant molecules.

**Limiting factors:** light intensity, CO2 concentration and temperature all change the rate of photosynthesis.`,
        diagramIds: [],
      },
      {
        id: "atp",
        heading: "4. ATP: the cell's energy currency",
        markdown: `**ATP** (adenosine triphosphate) has an adenine base, a ribose sugar and three phosphate groups. The bonds between the phosphates hold usable energy.

    ATP + H2O -> ADP + Pi + energy (about 30.5 kJ/mol)

Cells use this energy for muscle contraction, active transport, building proteins and nerve signals. ADP is then recharged:

    ADP + Pi + energy -> ATP

A cell recycles its whole ATP supply every minute or so. A person turns over roughly their **body weight in ATP each day**.

**Where ATP comes from in respiration**
| Stage | Location | Net ATP per glucose |
| --- | --- | --- |
| Glycolysis | cytoplasm | 2 |
| Krebs cycle | mitochondrial matrix | 2 |
| Electron transport chain | inner mitochondrial membrane | about 26-28 |
| Total | | about 30-32 |

Without oxygen, cells use fermentation, which yields only the 2 ATP of glycolysis.`,
        diagramIds: ["atp-cycle"],
      },
    ],
    practice: [
      {
        question: "Write the balanced equation for photosynthesis and state where the oxygen atoms in O2 come from.",
        answer:
          "Step 1: Reactants are carbon dioxide and water, with light: 6 CO2 + 6 H2O.\nStep 2: Products are glucose and oxygen: C6H12O6 + 6 O2.\nStep 3: Oxygen gas comes from the splitting of water in the light-dependent reactions, not from CO2.",
      },
      {
        question: "A plant is kept in the dark for 24 hours. Which stage stops first, and what happens to the Calvin cycle?",
        answer:
          "Step 1: The light-dependent reactions stop immediately because they need light.\nStep 2: ATP and NADPH are no longer produced.\nStep 3: The Calvin cycle runs briefly on stored ATP and NADPH, then stops.\nAnswer: no new sugar is made; the plant lives on stored starch via respiration.",
      },
      {
        question: "How many ATP does one glucose yield in aerobic respiration versus fermentation, and why the difference?",
        answer:
          "Step 1: Aerobic respiration yields about 30-32 ATP.\nStep 2: Fermentation yields 2 ATP (glycolysis only).\nStep 3: The difference is the Krebs cycle and electron transport chain, which need oxygen as the final electron acceptor.\nAnswer: roughly 15 times more with oxygen.",
      },
      {
        question: "Explain why photosynthesis and respiration are called complementary processes.",
        answer:
          "Step 1: The products of photosynthesis (glucose, O2) are the reactants of respiration.\nStep 2: The products of respiration (CO2, H2O) are the reactants of photosynthesis.\nStep 3: Matter cycles between them, while energy flows in as light and out as heat.\nAnswer: together they recycle carbon and oxygen through ecosystems.",
      },
    ],
    summary:
      "Photosynthesis turns CO2, water and light into glucose and O2. The light reactions make ATP and NADPH and release O2 from water. The Calvin cycle uses them to fix CO2 into sugar. Cells release energy from glucose through respiration and store it as ATP, which powers nearly all cell work.",
  },
  diagrams: [
    diagram(
      "energy-cycle",
      "Photosynthesis and respiration exchange matter; energy enters as light and leaves as heat.",
      `${SVG_OPEN("Cycle between photosynthesis and respiration")}<defs><marker id="a" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6z" fill="#333"/></marker></defs><rect width="320" height="200" fill="#fff"/><rect x="15" y="70" width="110" height="60" rx="8" fill="#dcfce7" stroke="#16a34a"/><text x="30" y="95" font-weight="bold">Photosynthesis</text><text x="30" y="112">chloroplast</text><rect x="195" y="70" width="110" height="60" rx="8" fill="#fee2e2" stroke="#dc2626"/><text x="205" y="95" font-weight="bold">Respiration</text><text x="205" y="112">mitochondrion</text><path d="M125 85 L195 85" stroke="#333" marker-end="url(#a)"/><path d="M195 115 L125 115" stroke="#333" marker-end="url(#a)"/><text x="132" y="78">glucose, O2</text><text x="132" y="132">CO2, H2O</text><text x="20" y="40" fill="#ca8a04">Sunlight in</text><path d="M60 45 L60 68" stroke="#ca8a04" stroke-width="2" marker-end="url(#a)"/><text x="215" y="40" fill="#b91c1c">ATP + heat out</text><path d="M250 68 L250 48" stroke="#b91c1c" stroke-width="2" marker-end="url(#a)"/></svg>`,
    ),
    diagram(
      "atp-cycle",
      "ATP releases energy by losing a phosphate; ADP is recharged using energy from food or light.",
      `${SVG_OPEN("ATP and ADP cycle")}<defs><marker id="b" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6z" fill="#333"/></marker></defs><rect width="320" height="200" fill="#fff"/><rect x="20" y="75" width="100" height="50" rx="8" fill="#fef9c3" stroke="#ca8a04"/><text x="42" y="97" font-weight="bold">ATP</text><text x="30" y="113">A - P ~ P ~ P</text><rect x="200" y="75" width="100" height="50" rx="8" fill="#e0e7ff" stroke="#4338ca"/><text x="225" y="97" font-weight="bold">ADP + Pi</text><text x="215" y="113">A - P ~ P</text><path d="M120 90 Q160 40 200 90" fill="none" stroke="#dc2626" stroke-width="2" marker-end="url(#b)"/><text x="125" y="48" fill="#dc2626">hydrolysis: energy released</text><path d="M200 112 Q160 165 120 112" fill="none" stroke="#059669" stroke-width="2" marker-end="url(#b)"/><text x="120" y="170" fill="#059669">respiration / light: energy added</text></svg>`,
    ),
  ],
};

// ---------------------------------------------------------------------------
// 4. Computer Science
// ---------------------------------------------------------------------------
const cs: SampleContent = {
  ref: "sample:cs-binary-search",
  lesson: {
    id: "cs-binary-search",
    title: "Computer Science: Binary Search & O(log n) Complexity",
    objectives: [
      "Explain how binary search halves the search space each step.",
      "Implement binary search correctly, avoiding off-by-one errors.",
      "Explain why binary search takes O(log n) time.",
      "Compare linear and binary search and state when each applies.",
    ],
    sections: [
      {
        id: "idea",
        heading: "1. The idea: guess, then halve",
        markdown: `Think of the number-guessing game: "I am thinking of a number from 1 to 100." The best strategy is to guess **50**. If told "higher", the answer is in 51-100, so you ruled out half in one guess. Guess 75 next, and so on. At most **7 guesses** find any number from 1 to 100.

**Binary search** applies this to a **sorted** array. Compare the target to the middle element:
- equal: found.
- target smaller: continue in the left half.
- target larger: continue in the right half.

**Requirement:** the data must be sorted, and you must have random access (jump to the middle in O(1)), as in an array.

**Compare with linear search**, which checks items one by one. For 1,000,000 items, linear search needs up to 1,000,000 checks. Binary search needs at most **20**.`,
        diagramIds: ["halving"],
      },
      {
        id: "algorithm",
        heading: "2. The algorithm",
        markdown: `Keep two indices, **low** and **high**, bounding the part of the array that might hold the target.

    function binarySearch(arr, target):
        low = 0
        high = arr.length - 1
        while low <= high:
            mid = low + floor((high - low) / 2)
            if arr[mid] == target: return mid
            if arr[mid] < target:  low = mid + 1
            else:                  high = mid - 1
        return -1        // not found

**Trace.** arr = [2, 5, 8, 12, 16, 23, 38, 56, 72, 91], target = 23.

| Step | low | high | mid | arr[mid] | Decision |
| --- | --- | --- | --- | --- | --- |
| 1 | 0 | 9 | 4 | 16 | 16 < 23, so low = 5 |
| 2 | 5 | 9 | 7 | 56 | 56 > 23, so high = 6 |
| 3 | 5 | 6 | 5 | 23 | found at index 5 |

**Common bugs**
- Using \`low < high\` and missing the last candidate.
- Setting \`low = mid\` or \`high = mid\`, which can loop forever. Always move **past** mid (mid + 1 or mid - 1).
- Computing mid as (low + high) / 2 in languages with fixed-size integers. The sum can overflow, so use low + (high - low) / 2.`,
        diagramIds: [],
      },
      {
        id: "complexity",
        heading: "3. Why it is O(log n)",
        markdown: `Each step halves the remaining items. Starting with n items, after k steps about n / 2^k remain. The search ends when 1 item is left:

    n / 2^k = 1  ->  k = log2(n)

So the worst case takes about **log2(n)** comparisons, written **O(log n)**. Big-O describes how work grows with input size and ignores constant factors.

| n | Linear search (worst) | Binary search (worst) |
| --- | --- | --- |
| 16 | 16 | 4 |
| 1,024 | 1,024 | 10 |
| 1,000,000 | 1,000,000 | 20 |
| 1,000,000,000 | 1,000,000,000 | 30 |

Doubling the data adds only **one** extra step. **Space:** the iterative version uses O(1) extra memory. A recursive version uses O(log n) stack space.

**Best case** is O(1) (target is the first middle). **Average and worst** cases are O(log n).`,
        diagramIds: ["growth"],
      },
      {
        id: "uses",
        heading: "4. Where binary search is used",
        markdown: `- **Dictionary and phone book lookup**: open near the middle, then narrow.
- **Database indexes** (B-trees) rely on the same halving idea.
- **Debugging with git bisect**: find the commit that introduced a bug among 1,000 commits in about 10 tests.
- **Searching on an answer**: find the smallest value x for which a yes/no condition becomes true, such as the minimum speed to finish a task in time.

**Trade-off.** Sorting costs O(n log n). If you search only once, linear search can be cheaper overall. If you search many times, sort once and use binary search.

**Check yourself.** Binary search on an unsorted array can return wrong answers, because discarding half of the array is only valid when order is guaranteed.`,
        diagramIds: [],
      },
    ],
    practice: [
      {
        question: "What is the maximum number of comparisons binary search needs on a sorted array of 1,000 elements?",
        answer:
          "Step 1: Find the smallest k with 2^k >= 1000.\nStep 2: 2^9 = 512 is too small and 2^10 = 1024 is enough.\nAnswer: about 10 comparisons.",
      },
      {
        question: "Trace binary search for target 8 in [1, 3, 5, 7, 9, 11, 13]. List low, high, mid at each step.",
        answer:
          "Step 1: low=0, high=6, mid=3, arr[3]=7 < 8, so low=4.\nStep 2: low=4, high=6, mid=5, arr[5]=11 > 8, so high=4.\nStep 3: low=4, high=4, mid=4, arr[4]=9 > 8, so high=3.\nStep 4: low=4 > high=3, so stop.\nAnswer: 8 is not present, return -1.",
      },
      {
        question: "A programmer writes mid = (low + high) / 2 and loops with while (low < high). Name two possible problems.",
        answer:
          "Step 1: low + high can overflow a fixed-size integer for very large arrays. Use low + (high - low) / 2.\nStep 2: With low < high the loop exits when one candidate remains, so a single-element range is never checked and the target can be missed.\nAnswer: use low <= high and the safe midpoint formula.",
      },
      {
        question: "You have 1,000 commits and the bug exists in the latest but not the first. How many tests does git bisect need at most?",
        answer:
          "Step 1: Each test halves the range of suspect commits.\nStep 2: log2(1000) is about 9.97.\nStep 3: Round up.\nAnswer: at most 10 tests.",
      },
    ],
    summary:
      "Binary search finds a target in a sorted array by repeatedly comparing with the middle element and discarding half the range. It runs in O(log n) time and O(1) space when iterative. It needs sorted data, and care with the loop condition, the index updates and the midpoint formula.",
  },
  diagrams: [
    diagram(
      "halving",
      "Each comparison with the middle element discards half of the remaining range.",
      `${SVG_OPEN("Array being halved in binary search")}<rect width="320" height="200" fill="#fff"/><text x="10" y="20" font-weight="bold">Find 23 in a sorted array</text><g stroke="#333" fill="#e0f2fe"><rect x="10" y="30" width="30" height="24"/><rect x="40" y="30" width="30" height="24"/><rect x="70" y="30" width="30" height="24"/><rect x="100" y="30" width="30" height="24"/><rect x="130" y="30" width="30" height="24" fill="#fde68a"/><rect x="160" y="30" width="30" height="24"/><rect x="190" y="30" width="30" height="24"/><rect x="220" y="30" width="30" height="24"/><rect x="250" y="30" width="30" height="24"/><rect x="280" y="30" width="30" height="24"/></g><text x="20" y="46">2</text><text x="50" y="46">5</text><text x="80" y="46">8</text><text x="106" y="46">12</text><text x="136" y="46">16</text><text x="166" y="46">23</text><text x="196" y="46">38</text><text x="226" y="46">56</text><text x="256" y="46">72</text><text x="286" y="46">91</text><text x="124" y="72" fill="#b45309">mid: 16 &lt; 23, discard left half</text><g stroke="#333" fill="#e0f2fe"><rect x="160" y="90" width="30" height="24"/><rect x="190" y="90" width="30" height="24" fill="#fde68a"/><rect x="220" y="90" width="30" height="24"/><rect x="250" y="90" width="30" height="24"/><rect x="280" y="90" width="30" height="24"/></g><text x="166" y="106">23</text><text x="196" y="106">38</text><text x="226" y="106">56</text><text x="256" y="106">72</text><text x="286" y="106">91</text><text x="160" y="132" fill="#b45309">...and so on</text><g stroke="#333" fill="#bbf7d0"><rect x="160" y="145" width="30" height="24"/></g><text x="166" y="161">23</text><text x="200" y="161" fill="#15803d">found in 3 steps</text></svg>`,
    ),
    diagram(
      "growth",
      "Linear search grows with n; binary search grows very slowly with log n.",
      `${SVG_OPEN("Growth of n versus log n")}<rect width="320" height="200" fill="#fff"/><line x1="40" y1="170" x2="300" y2="170" stroke="#333"/><line x1="40" y1="170" x2="40" y2="15" stroke="#333"/><path d="M40 170 L280 25" fill="none" stroke="#dc2626" stroke-width="2.5"/><path d="M40 170 Q70 100 120 85 T290 62" fill="none" stroke="#1d4ed8" stroke-width="2.5"/><text x="200" y="45" fill="#dc2626">O(n) linear search</text><text x="170" y="95" fill="#1d4ed8">O(log n) binary search</text><text x="150" y="190">input size n</text><text x="6" y="100">steps</text></svg>`,
    ),
  ],
};

export const SAMPLE_CONTENT: SampleContent[] = [calculus, algebra, biology, cs];

// BEGIN GENERATED MANIFESTS (computed from content; verify with verifyBundle)
const MANIFESTS: Record<string, BundleManifest> = {
  "calculus-derivatives": {
    "schema": 1,
    "id": "0e9e5f8bb4ee7a1694668e9fd56a53465a812589456c1cce91917bbd39661779",
    "title": "Calculus: Derivatives & Instantaneous Rate of Change",
    "source": {
      "kind": "text",
      "ref": "sample:calculus-derivatives",
      "originalBytes": 52428800
    },
    "createdAt": "2026-01-15T00:00:00.000Z",
    "language": "en",
    "reviewStatus": "unreviewed",
    "files": [
      {
        "path": "lesson.json",
        "bytes": 5234,
        "sha256": "6703469963742e7e5864689d3093a2f308f4f0c1e8d623f0e9515aff718de93e",
        "mime": "application/json"
      },
      {
        "path": "diagrams/secant-to-tangent.svg",
        "bytes": 951,
        "sha256": "f410ecc24c2af591109e4684e376a9ab2e1c89fcddaa78953af857722f19147d",
        "mime": "image/svg+xml"
      },
      {
        "path": "diagrams/derivative-sign.svg",
        "bytes": 703,
        "sha256": "864e2806602bd1187bee80ec0eb137c9e404867dd471f55422ff81cf7f6571a5",
        "mime": "image/svg+xml"
      }
    ],
    "chunkSize": 16384,
    "chunks": [
      "66b33afeb5b675cb9af446556c56739c2a896dfa73d737b4905bdc8dfe1f16ba"
    ],
    "totalBytes": 7391,
    "gzipBytes": 3017
  },
  "algebra-linear-equations": {
    "schema": 1,
    "id": "6e03c30053ca5d325599d215097ff07a1e4263455121e683d5d5dc8c072f29b9",
    "title": "Algebra: Linear Equations, Slope & Intercepts",
    "source": {
      "kind": "text",
      "ref": "sample:algebra-linear-equations",
      "originalBytes": 52428800
    },
    "createdAt": "2026-01-15T00:00:00.000Z",
    "language": "en",
    "reviewStatus": "unreviewed",
    "files": [
      {
        "path": "lesson.json",
        "bytes": 4762,
        "sha256": "8df273698b2b7226897ac734a2cdbb41e0a56603487ae30c7ce8095c588f1d81",
        "mime": "application/json"
      },
      {
        "path": "diagrams/slope-triangle.svg",
        "bytes": 843,
        "sha256": "66235264eed5a55a545cb5e76bca9b5cc73d485cee04799cfc717467ef0507e4",
        "mime": "image/svg+xml"
      },
      {
        "path": "diagrams/line-intercepts.svg",
        "bytes": 733,
        "sha256": "53272fefce2e71fb31eb6e1c1e077bd779b2c47388e6d359ef2820d608858751",
        "mime": "image/svg+xml"
      }
    ],
    "chunkSize": 16384,
    "chunks": [
      "ec0266d8ba97d952ac3b84f43a0c78e8dfad29e10a213b93e7524f8b979c7918"
    ],
    "totalBytes": 6805,
    "gzipBytes": 2729
  },
  "biology-photosynthesis-atp": {
    "schema": 1,
    "id": "6160e807e7f5ea1020011bb3af66d1b9b9adc56b6ee58baa8e4b802ee0b8c637",
    "title": "Biology: Photosynthesis & Cellular Energy (ATP)",
    "source": {
      "kind": "text",
      "ref": "sample:biology-photosynthesis-atp",
      "originalBytes": 52428800
    },
    "createdAt": "2026-01-15T00:00:00.000Z",
    "language": "en",
    "reviewStatus": "unreviewed",
    "files": [
      {
        "path": "lesson.json",
        "bytes": 5679,
        "sha256": "7d554e1bd59dcc73df7b95357188e0fb01948dd05cb78b001ee936429592e0eb",
        "mime": "application/json"
      },
      {
        "path": "diagrams/energy-cycle.svg",
        "bytes": 1202,
        "sha256": "878dafba26c70e3567ebd81646d625e920e333a7b3e7a0d1e67bb9747ac1bb30",
        "mime": "image/svg+xml"
      },
      {
        "path": "diagrams/atp-cycle.svg",
        "bytes": 1037,
        "sha256": "882465eeea97990471e594963baad4a844e27649f67cf1b0731e034fd76dd4f2",
        "mime": "image/svg+xml"
      }
    ],
    "chunkSize": 16384,
    "chunks": [
      "26beac86c015f203c04b4f4916ce20086fa7a9bd0697645fbc5c4e3553dca9e7"
    ],
    "totalBytes": 8479,
    "gzipBytes": 3259
  },
  "cs-binary-search": {
    "schema": 1,
    "id": "c76230feadaffa310ae14f897f13326f4824c24c5785e48112d3616179ba553f",
    "title": "Computer Science: Binary Search & O(log n) Complexity",
    "source": {
      "kind": "text",
      "ref": "sample:cs-binary-search",
      "originalBytes": 52428800
    },
    "createdAt": "2026-01-15T00:00:00.000Z",
    "language": "en",
    "reviewStatus": "unreviewed",
    "files": [
      {
        "path": "lesson.json",
        "bytes": 5693,
        "sha256": "8eafdc3e4f7ed5c13029c6a93abb9a61a023d08b23031b2a3b46aae86d796465",
        "mime": "application/json"
      },
      {
        "path": "diagrams/halving.svg",
        "bytes": 1812,
        "sha256": "b542ea9de79a94321b5ed02ebb83b6d94eed0c7dce0f40f6c3e6cb1b99cb7f29",
        "mime": "image/svg+xml"
      },
      {
        "path": "diagrams/growth.svg",
        "bytes": 675,
        "sha256": "efc4f91384f03eb2179fa73144d23474a4dc4bcbf4e270b3e57746714cd4e5bc",
        "mime": "image/svg+xml"
      }
    ],
    "chunkSize": 16384,
    "chunks": [
      "8f2b660fd199013e4b8c0cffbd629beba2890070632723cfdc68ce9398cb5cfd"
    ],
    "totalBytes": 8778,
    "gzipBytes": 3267
  }
};
// END GENERATED MANIFESTS

export const SAMPLE_BUNDLES: Bundle[] = SAMPLE_CONTENT.flatMap(({ lesson, diagrams }) => {
  const manifest = MANIFESTS[lesson.id];
  return manifest ? [{ manifest, lesson, diagrams }] : [];
});

export function getSampleBundleById(id: string): Bundle | undefined {
  return SAMPLE_BUNDLES.find((b) => b.manifest.id === id || b.lesson.id === id);
}

export { ORIGINAL_BYTES as SAMPLE_ORIGINAL_BYTES };
