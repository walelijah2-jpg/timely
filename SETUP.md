# Connect the leaderboard
1. Create a free project at supabase.com.
2. SQL Editor > New query: paste all of supabase.sql and click Run.
3. Authentication settings:
   - Set Site URL to your Vercel link.
   - While testing, you can turn "Confirm email" off. Turn it on (with your own email sender) before real users join.
4. Copy the Project URL and the publishable (anon) key into config.js.
   Never use the secret or service_role key.
5. Upload the changed files to GitHub. Vercel redeploys by itself.
