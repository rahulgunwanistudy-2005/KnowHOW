# 009 Free model fallback
Forge LLM runs first. Only the daily token cap or Atlassian's hourly quota moves a drill to open models on Groq, and only when an admin has turned the fallback on.
The switched step restarts, so one model runs all five trials and the grading, and its own controls calibrate it. The Replay names the model.
Free limits are tight, so the fallback uses one call per trial, trims retrieved text to 8,000 characters and continues in a new queue job when it must wait.
Declaring `api.groq.com` sends user content outside Atlassian, so the app does not claim the Runs on Atlassian badge. Groq's terms bar training on inputs.
