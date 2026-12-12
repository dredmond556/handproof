# Sign-up emails

## Why this matters now

Supabase's built-in email service is for testing only. It sends **2 messages an hour** and **only to addresses on your Supabase team**, so a stranger who signs up will probably never receive their confirmation email. Until you do this, assume most new sign-ups can't confirm their account.

Fixing it takes three things: a sending service, a few DNS records on `handproof.ai`, and pasting the details into Supabase. These steps can't be done from code; they're account settings. About 20 minutes.

## 1. Pick a sender (Resend is the easiest)

1. Make a free account at resend.com (free plan: 3,000 emails a month, 100 a day).
2. **Domains → Add domain → `handproof.ai`.** Resend shows a short list of DNS records.
3. At Namecheap: **Domain List → Manage → Advanced DNS → Add new record**, and add each record exactly as Resend shows it (usually a TXT for SPF, a TXT for DKIM, and an MX for a `send` subdomain). Don't touch your existing `@` and `www` records. Click **Verify** in Resend; it can take a few minutes up to an hour.
4. **API Keys → Create** a key with "Sending access" and copy it. You only see it once.

(Brevo, SendGrid or Postmark work the same way if you prefer them.)

## 2. Point Supabase at it

Supabase dashboard → your project → **Authentication → Emails → SMTP Settings → Enable custom SMTP**:

| Field | Value |
| --- | --- |
| Sender email | `noreply@handproof.ai` (any address on the verified domain) |
| Sender name | `Handproof` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | the API key from step 1 |

Save. Supabase checks the connection when you save, so a wrong value fails right there.

Then **Authentication → Rate Limits**: custom SMTP starts at 30 emails an hour. That's fine to start; raise it before you invite a whole class at once.

## 3. Paste the branded emails

**Authentication → Emails → Templates**. For each one, set the subject and paste the matching file from `supabase/email-templates/`:

| Template | Subject | File |
| --- | --- | --- |
| Confirm sign up | Confirm your email for Handproof | `confirm-signup.html` |
| Reset password | Reset your Handproof password | `reset-password.html` |
| Magic link | Your Handproof sign-in link | `magic-link.html` |
| Change email address | Confirm your new Handproof email | `change-email.html` |

Don't change the `{{ .ConfirmationURL }}` parts; Supabase fills them in.

## 4. Test it

1. Sign up on the site with a Gmail or Outlook address you own.
2. The email should arrive within a minute. Check spam the first time.
3. In Gmail open the message → **Show original** and confirm SPF, DKIM and DMARC say PASS.
4. Click the button. You should land signed in on your Account page.
5. Try "forgot password" the same way.

If mail lands in spam, the usual cause is a DNS record that hasn't verified yet, or a sender address that isn't on the verified domain.

## Also worth doing

- **Authentication → Providers → Email → Leaked password protection** (may need a paid plan).
- Keep `CONFIG.contact` blank unless you want a public address shown; these emails don't need it.
- If you later want replies to reach a person, make a real mailbox for `help@handproof.ai` and say so in the footer line of the templates.
