<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules
- A student's own saved timetable (`meta.personalTimetable`) wins over the admin-published class timetable on that device; the published sync must skip while the flag is set. Why: students update their timetable before an admin publishes one.
- Replace private timetable rows through `replacePrivateTimetable` (delete then insert), never upsert alone. Why: upsert leaves deleted classes behind and they come back on the next sign-in.
- Reminders are local (no push server): they fire from the open app and use the service worker's `showNotification` first. Why: Android refuses `new Notification()`.
