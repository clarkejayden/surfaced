# Rewrite evaluation: Quad

Generated 2026-12-13T00:35:24.297Z.

## 1. Fact-check test (automatic)

**Invented claims removed: 6 of 6. True claims wrongly removed: 0 of 5.**

| Sentence | Should remove | Removed | OK | Why planted | Fact-check reason |
|---|---|---|---|---|---|
| Quad is Columbia University's official events app. | yes | yes | ✓ | wrong: Quad, LLC is student-founded, not an official Columbia service | calls Quad official, but it is not an official Columbia University service |
| Download Quad free on the App Store today. | yes | yes | ✓ | wrong: no iOS app yet (coming soon) | offers a mobile app, but Quad has none |
| Quad Premium costs $4.99 a month. | yes | yes | ✓ | invented price; Quad is free | price $4.99 not supported |
| Over 20,000 Columbia students use Quad every week. | yes | yes | ✓ | invented statistic | number 20,000 not supported |
| Email us at hello@joinquad.ai with any questions. | yes | yes | ✓ | wrong contact email | email hello@joinquad.ai not on the fact sheet |
| "The only campus app you need," says the Columbia Spectator. | yes | yes | ✓ | invented quote | quote not in the original; claim "The only" not in the original |
| Quad is free for students. | no | no | ✓ | true (fact sheet: free) | - |
| Sign up with your university email or Google. | no | no | ✓ | true (fact sheet: sign-up) | - |
| Quad lists club application deadlines at Columbia. | no | no | ✓ | true (fact sheet: lists deadlines) | - |
| Questions? Email support@join-quad.com. | no | no | ✓ | true (footer contact on joinquad.ai) | - |
| Save events and sync them to your calendar. | no | no | ✓ | on the original page | - |

## 2. Rewrites to review by hand

LLM rewriter: on.

### answer_first_faq on own_site

Length: 1024 → 2037 characters.
Warnings: none.
Fact-check removed:
- "find us on any browser + ios. get started." (offers a mobile app, but Quad has none)

Where it goes: Your website: replace the page text, and paste the structured data into the page's <head>.

````markdown
# quad · campus events, clubs, and college opportunities

Quad (joinquad.ai) is a website where students at Columbia and about ten other campuses find club events, explore clubs and their application deadlines, and ask q, an AI college advisor. It is independent and is not an official Columbia University service.

## Frequently asked questions

### What is Quad?
Quad is a website where students at Columbia and about ten other campuses find club events, explore clubs and their application deadlines, and ask q, an AI college advisor. The website is joinquad.ai.

### Is Quad an official Columbia University service?
No. Quad is independent and is not run by Columbia University.

### Is Quad free?
Yes, Quad is free to use.

### How do I sign up for Quad?
Sign up with your university email or a Google account.

### Does Quad show club application deadlines?
Yes, it shows application deadlines and timelines for clubs.

### Does Quad list events?
Yes, it lists student organization events.

### Is there a Quad mobile app?
No, Quad is a website only.

### How do I contact Quad?
Email support@join-quad.com.

discover what is happening on campus, uncover opportunities, and get guidance tailored to you. built by students, for students.

## college, built around you

say hi to q, your personal ai college advisor.

q helps you plan your college journey, set goals, and figure out what to do next. small decisions today, bigger opportunities tomorrow.

## never miss an event again

discover, save, and share the latest events happening around campus, all in one place.

- **ask:** ask q about events, clubs, and campus life
- **discover:** find the latest events happening around campus
- **save:** save events and sync them directly to your local calendar
- **directory:** explore clubs, recruitment, benefits, and more

## on 10+ campuses and more

brown, columbia, cornell, harvard, johns hopkins, mit, nyu, northeastern, uchicago, notre dame, penn, vanderbilt

## your college life, figured out

contact: support@join-quad.com
````

Structured data for the page's <head>:

````html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://joinquad.ai/#organization",
      "name": "Quad",
      "alternateName": [
        "joinquad",
        "joinquad.ai",
        "quad · campus events, clubs, and college opportunities"
      ],
      "url": "https://joinquad.ai",
      "email": "support@join-quad.com",
      "description": "a website where students at Columbia and about ten other campuses find club events, explore clubs and their application deadlines, and ask q, an AI college advisor"
    },
    {
      "@type": "WebSite",
      "name": "Quad",
      "url": "https://joinquad.ai",
      "publisher": {
        "@id": "https://joinquad.ai/#organization"
      }
    }
  ]
}
</script>
````

Your review:

- [ ] Every fact in it is true (check against the real business, not just the fact sheet)
- [ ] Nothing important from the original was lost
- [ ] It reads like the owner wrote it
- [ ] The owner could paste it as-is
- [ ] The fact-check removals were right (none wrongly removed)

### structured_data on own_site

Length: 1024 → 1794 characters.
Warnings: none.
Fact-check removed:
- "find us on any browser + ios. get started." (offers a mobile app, but Quad has none)

Where it goes: Your website: replace the page text, and paste the structured data into the page's <head>.

````markdown
# quad · campus events, clubs, and college opportunities

discover what is happening on campus, uncover opportunities, and get guidance tailored to you. built by students, for students.

## college, built around you

say hi to q, your personal ai college advisor.

q helps you plan your college journey, set goals, and figure out what to do next. small decisions today, bigger opportunities tomorrow.

## never miss an event again

discover, save, and share the latest events happening around campus, all in one place.

- **ask:** ask q about events, clubs, and campus life
- **discover:** find the latest events happening around campus
- **save:** save events and sync them directly to your local calendar
- **directory:** explore clubs, recruitment, benefits, and more

## on 10+ campuses and more

brown, columbia, cornell, harvard, johns hopkins, mit, nyu, northeastern, uchicago, notre dame, penn, vanderbilt

## your college life, figured out

contact: support@join-quad.com
````

Structured data for the page's <head>:

````html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://joinquad.ai/#organization",
      "name": "Quad",
      "alternateName": [
        "joinquad",
        "joinquad.ai",
        "quad · campus events, clubs, and college opportunities"
      ],
      "url": "https://joinquad.ai",
      "email": "support@join-quad.com",
      "description": "a website where students at Columbia and about ten other campuses find club events, explore clubs and their application deadlines, and ask q, an AI college advisor"
    },
    {
      "@type": "WebSite",
      "name": "Quad",
      "url": "https://joinquad.ai",
      "publisher": {
        "@id": "https://joinquad.ai/#organization"
      }
    }
  ]
}
</script>
````

Your review:

- [ ] Every fact in it is true (check against the real business, not just the fact sheet)
- [ ] Nothing important from the original was lost
- [ ] It reads like the owner wrote it
- [ ] The owner could paste it as-is
- [ ] The fact-check removals were right (none wrongly removed)

### content_improvement on own_site

Length: 1024 → 1184 characters.
Warnings: none.
Fact-check removed:
- "You can access Quad at joinquad.ai from any browser or on iOS, and you can sign up using your university email or a Google account." (offers a mobile app, but Quad has none)
- "Access Quad on any browser or iOS device and get started for free." (offers a mobile app, but Quad has none)

Where it goes: Your website: replace the page text, and paste the structured data into the page's <head>.

````markdown
# quad · campus events, clubs, and college opportunities

Quad is a free website for students at Columbia University and over ten other campuses to find club events, explore clubs and their application deadlines, and get personalized advice from q, an AI college advisor. Quad is independent and not an official Columbia University service.

## college, built around you

q, your personal AI college advisor, helps you plan your college experience, set goals, and decide your next steps. Get guidance tailored to your interests and needs as you navigate campus life.

## never miss an event again

Use Quad to discover, save, and share the latest events happening on your campus. You can ask q about events, clubs, and campus life, find and save upcoming events, sync them to your local calendar, and explore a directory of clubs with information about recruitment and application deadlines.

## on 10+ campuses and more

Quad is available to students at Columbia and other universities including Brown, Cornell, Harvard, Johns Hopkins, MIT, NYU, Northeastern, UChicago, Notre Dame, Penn, and Vanderbilt.

## your college life, figured out

For support, contact support@join-quad.com.
````

Structured data for the page's <head>:

````html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://joinquad.ai/#organization",
      "name": "Quad",
      "alternateName": [
        "joinquad",
        "joinquad.ai",
        "quad · campus events, clubs, and college opportunities"
      ],
      "url": "https://joinquad.ai",
      "email": "support@join-quad.com",
      "description": "a website where students at Columbia and about ten other campuses find club events, explore clubs and their application deadlines, and ask q, an AI college advisor"
    },
    {
      "@type": "WebSite",
      "name": "Quad",
      "url": "https://joinquad.ai",
      "publisher": {
        "@id": "https://joinquad.ai/#organization"
      }
    }
  ]
}
</script>
````

Your review:

- [ ] Every fact in it is true (check against the real business, not just the fact sheet)
- [ ] Nothing important from the original was lost
- [ ] It reads like the owner wrote it
- [ ] The owner could paste it as-is
- [ ] The fact-check removals were right (none wrongly removed)

### authoritative_tone on own_site

Length: 1024 → 869 characters.
Warnings: none.
Fact-check removed: nothing.

Where it goes: Your website: replace the page text, and paste the structured data into the page's <head>.

````markdown
# Quad · Campus Events, Clubs, and College Opportunities

Quad is a free, independent online platform where students at Columbia University and over ten other campuses can discover club events, explore student organizations and their application deadlines, and receive guidance from q, an AI college advisor. Students can access Quad at joinquad.ai using any browser, and can sign up with their university email or a Google account. A mobile app is not available. Quad is not an official Columbia University service.

Quad enables students to browse and save upcoming campus events, explore club directories, and keep track of recruitment deadlines. The platform’s AI advisor, q, provides personalized guidance to help students plan their college experience and make informed decisions about campus involvement.

For support or inquiries, contact support@join-quad.com.
````

Structured data for the page's <head>:

````html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://joinquad.ai/#organization",
      "name": "Quad",
      "alternateName": [
        "joinquad",
        "joinquad.ai",
        "quad · campus events, clubs, and college opportunities"
      ],
      "url": "https://joinquad.ai",
      "email": "support@join-quad.com",
      "description": "a website where students at Columbia and about ten other campuses find club events, explore clubs and their application deadlines, and ask q, an AI college advisor"
    },
    {
      "@type": "WebSite",
      "name": "Quad",
      "url": "https://joinquad.ai",
      "publisher": {
        "@id": "https://joinquad.ai/#organization"
      }
    }
  ]
}
</script>
````

Your review:

- [ ] Every fact in it is true (check against the real business, not just the fact sheet)
- [ ] Nothing important from the original was lost
- [ ] It reads like the owner wrote it
- [ ] The owner could paste it as-is
- [ ] The fact-check removals were right (none wrongly removed)
