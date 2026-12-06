# Huebreaker

A dark, minimal color code-breaking game that runs in the browser. A secret code of colors is hidden; crack it using only the clues you get after each guess:

- **White dot**: right color, right spot
- **Grey dot**: right color, wrong spot
- **Empty**: nothing more matches

## Features

- 3–6 colors, 3–8 slots, 1–20 attempts
- Optional "no repeated colors" mode (forced on when there are more slots than colors)
- Click/tap a color to fill the highlighted slot, or drag it onto any slot (mouse and touch)
- Drag a placed color to swap it with another slot, or off the row to remove it
- Keyboard: `1`–`6` place colors, `←` `→` move, `Backspace` delete, `Enter` check
- "Show numbers on colors" option for telling colors apart
- Your settings and the game in progress are saved in the browser

## Files

| File | What it is |
| --- | --- |
| `index.html` | Page structure |
| `styles.css` | All styling |
| `app.js` | Game logic, drag and drop, settings |
| `favicon.svg` | Browser tab icon |

No build step and no dependencies: it's plain HTML, CSS and JavaScript.

## Publish on GitHub Pages

1. In GitHub Desktop: **File → Add Local Repository…**, choose this folder, then click **create a repository** when it offers to.
2. Click **Publish repository**. Untick "Keep this code private" (Pages on a free account needs a public repo).
3. On github.com, open the repo → **Settings → Pages**.
4. Under **Build and deployment**, set Source to **Deploy from a branch**, Branch to **main**, folder **/ (root)**, then **Save**.
5. After a minute or two the game is live at `https://<your-username>.github.io/<repo-name>/`.

## Run locally

Open `index.html` directly in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

then visit http://localhost:8000.
