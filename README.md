# Runescapdle MVP (vanilla JS)

This is a minimal client-side prototype of a Wordle/Loldle-style daily guessing game.

## Run locally
Because the app fetches JSON, serve it with a local web server (opening the HTML file directly can fail in some browsers).

## Files
- `index.html` – UI skeleton
- `styles.css` – minimal styling + flip animation
- `app.js` – logic (daily pick, autocomplete, grid, streak)
- `data/quests.sample.json` – small sample dataset

## Dataset notes
- `nameLen` is based on **alphanumeric characters only** (letters + digits). Punctuation/spaces are ignored.
- The script currently filters out any quest with `difficulty === "Special"`.

## Next steps (when you’re ready)
- Replace `data/quests.sample.json` with your full dataset
- Add “share” output (emoji grid)
- Add a serverless function if you want to hide the daily answer publicly
