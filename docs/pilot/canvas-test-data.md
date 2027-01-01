# Canvas test data: 200 synthetic students

Fills a **Canvas sandbox** with synthetic students, quizzes and grades, so the Canvas importer and the dashboard show real numbers that you can check against the Canvas gradebook. Nothing here is real student data.

> Never run this against a real school's Canvas. Use your own sandbox or a free test account.

## What it creates

| Item | Details |
| --- | --- |
| Course | "PlugLytics Test Course (synthetic data)", published, with Section A and Section B |
| People | 1 test teacher and 200 test students (`student001@pluglytics-test.example` and so on). `.example` addresses never receive email, and no invitations are sent |
| Assignment groups | Assignments, Quizzes, Exams (the importer counts "Exams" as exams) |
| Assignments | 3 past assignments and 1 upcoming one |
| Classic Quizzes | Quiz 1, Quiz 2 and a Midterm Exam, with multiple-choice questions. Each student really takes them, and Canvas grades them |
| Grades | Each student has a steady level, so strong students stay strong. About 1 in 8 is at risk and misses more work. Some work is late, missing or excused |

The grades are the same on every run (fixed random seed), unless you pass `--seed <number>`.

**Known limits:** all quizzes and submissions carry today's date as the time they were turned in, so Canvas would mark all past assignments late. The script clears that for on-time work (status "None") and marks late work as 2 days late. Page views and activity time stay empty, because the API cannot create real clicks.

## 1. Get an admin token

You must be an **account admin** in the sandbox, because the script creates users and acts as them.

1. In Canvas, open **Account > Settings > New Access Token**. Purpose: "PlugLytics seeding". Set an expiry date of a few days.
2. Copy the token and add it to `.env` on your own computer (never commit it):

```
CANVAS_BASE_URL=https://your-sandbox.instructure.com
CANVAS_SEED_TOKEN=paste-the-token-here
# Optional: a password for the first 10 test students, for the New Quiz test below
CANVAS_SEED_PASSWORD=choose-a-test-password
```

`CANVAS_API_TOKEN` (used by the importer) also works if `CANVAS_SEED_TOKEN` is not set, but a separate token that you delete afterwards is safer.

## 2. Try a small run first

```bash
npm run seed:canvas -- --students 5
```

Open the course in Canvas and check the gradebook. If it looks right, delete it (step 6) and do the full run.

## 3. Full run

```bash
npm run seed:canvas
```

It takes about 15 to 30 minutes, because Canvas limits how fast one token can make changes. If it stops (network, laptop sleep), run the same command again: it continues where it stopped. Progress is saved in `data/canvas-seed-state.json`.

## 4. Import into PlugLytics

The script prints the course ID at the end.

```bash
npm run import:canvas -- <course id>
npm run dev
```

The import needs a permanent database, so run it on your computer, not on the Vercel demo. Then sign in as an admin and compare the dashboard with the Canvas gradebook.

## 5. New Quizzes, by hand (5 to 10 students)

The Canvas API cannot take a New Quiz as a student, so this part is manual.

1. In the test course, create a **New Quiz** in the Quizzes group with a few multiple-choice questions, and publish it.
2. Log in as `student001@pluglytics-test.example` to `student010@...` with `CANVAS_SEED_PASSWORD`, in a private browser window, and take the quiz. Give a mix of good and bad answers, and leave one student without a submission.
3. Run `npm run import:canvas -- <course id>` again and check that the New Quiz scores appear.

## 6. Clean up

```bash
npm run seed:canvas -- --cleanup
```

This deletes the test course and every test user the script made. Then delete the access token in Canvas.
