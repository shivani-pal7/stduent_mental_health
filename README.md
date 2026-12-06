# StudentMind - student mental health score (Flask + Random Forest + Gemini)

Predicts a student's `Mental_Health_Score` (about 3 to 10) from 12 habits, shows a what-if analysis and tips,
and asks Gemini for a personal plan. Same structure as CardioCheck, new look (indigo/violet/teal, dark mode).

## Run locally
```
python -m venv .venv && .venv\Scripts\activate      (Mac/Linux: source .venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env      (then put your Gemini key and admin login in .env)
python app.py               -> http://127.0.0.1:5000
```
The model file is `model/Mental_Health_Model.pkl` (your notebook's full pipeline, scikit-learn 1.9.0 - keep that version).

## Deploy (Render + Neon, like CardioCheck)
1. Push this folder to GitHub (from inside the `studentmind` folder only: `git add .`, `git commit`, `git push`).
2. Neon: create a free project, copy its connection string.
3. Render: New Web Service from the repo (it reads `render.yaml`). In Environment add:
   `DATABASE_URL`, `GEMINI_API_KEYS`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CONTACT_EMAIL`, and (for reset e-mails) `BREVO_API_KEY`, `MAIL_FROM`.
   Never paste keys into the code, GitHub or chat.
4. Open `/healthz` - it should show `{"model":true,"gemini":true,"ok":true}`.

## Pages
Home, Login/Sign up/Forgot/Reset, Check, Result (score ring, vs average, what-if, tips, Gemini plan, PDF), History (+ change password,
delete account), Admin, About, Privacy, Terms, Contact, chat widget. Languages: English, Hindi, Marathi.

## Notes
- The model is the default Random Forest from the notebook (test R² 0.878, MAE 0.347), not the tuned one.
- It barely uses the `Stress_Level` input (social-media hours dominate), so the what-if may show no gain for stress.
- Trained on ages 18-24; the result page warns for other ages.
