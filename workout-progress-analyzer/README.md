# Workout Progress Analyzer

A browser-based BMGT302 workout dashboard. The site opens with synthetic sample data. Use **Open my log** to switch to a separate history stored in your browser.

## Run locally

From this folder, run `python3 -m http.server 8765` and open [localhost:8765](http://localhost:8765/). No installation or build is required. The folder can also be served directly by GitHub Pages.

## Use the dashboard

- Choose **Import CSV** to preview a Strong export. Confirm the units for any rows without a unit and map workout names to routines where appropriate. Exact re-imports are skipped, and revised copies of existing sessions can be reviewed before replacement.
- Choose **Log workout** to enter sets in pounds or kilograms. The editor shows the previous logged session for an entered exercise. Use **Workout log** to correct existing workouts.
- Choose **Manage routines** to create or rename routines and assign exercises. A workout's routine tag controls the dashboard on which it appears.
- Use **Date range** and the unit toggle to review the dashboard. Select an exercise or status to drill into scores and sets.

## How to verify a score

Each exercise uses the highest eligible estimated strength score in each session. A set scores weight × (1 + reps ÷ 30), except singles use the logged weight. For example, a set of 50 lb for 8 reps scores 63.33 lb, and a set of 55 lb for 8 reps scores 69.67 lb. The displayed change is +10.0%. The site compares first and latest eligible scores after three sessions spanning at least 14 days. The **How progress is calculated** link explains the inclusion and classification rules.

Logged workouts persist in browser storage. Clearing that storage removes them. Imports and edits run on the device.
