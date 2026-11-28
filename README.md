# CP-Algorithms Atlas — Bottom-Up Dependency Graph

A zero-build static web app for GitHub Pages that maps the complete [cp-algorithms.com](https://cp-algorithms.com/) curriculum (**163 articles across all 10 categories**) as a bottom-up dependency DAG from **Layer 0 (Foundational Primitives)** to **Layer 3 (Advanced Synthesis)**.

## Features
- **Complete Curriculum (`algorithms.json`)**: All 163 articles across Algebra, Data Structures, Dynamic Programming, String Processing, Linear Algebra, Combinatorics, Numerical Methods, Geometry, Graphs, and Miscellaneous.
- **60 FPS Canvas Edge Layer**: All 207 dependency curves and arrowheads render on a single viewport-culled HiDPI `<canvas>` layer synchronized via `requestAnimationFrame`.
- **Direct Article Links**: Every node card includes a `↗` button linking directly to its exact `https://cp-algorithms.com/...` page in a new tab.
- **Interactive Exploration**:
  - Click or hover any node to highlight its transitive **Prerequisites** (cyan) and **Unlocks** (emerald).
  - **Focus Subgraph** mode isolates and compacts the selected algorithm's complete dependency chain.
  - **Side Inspector** displays the Core Invariant, C++ Implementation Notes, complexity, and clickable prerequisite/unlock pills.
- **Progress Tracking (`localStorage` + JSON)**: Track each topic as `Unread`, `Read`, or `Typed`, filter by `Ready` (prerequisites satisfied), and export/import progress as JSON.

## Local Preview & GitHub Pages
Zero build tools required. Serve the directory with any static HTTP server:
```bash
python -m http.server 8000
```
To host on GitHub Pages, push the files (`index.html`, `style.css`, `app.js`, `algorithms.json`, `.nojekyll`) to your repository root or `docs/` folder and enable Pages in repository settings.
