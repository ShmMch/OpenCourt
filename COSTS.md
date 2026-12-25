# Costs

An estimate, not a guarantee. Prices were read from Cloudflare's documentation in December 2026.

| Stage | Monthly |
|---|---|
| Phase 1: site and API | **$0**, free plan |
| Phases 2 to 4 without email (Google login, in-app notices) | **$0** expected on the free plan |
| With email to members | **$5** (Workers Paid), plus an own domain, billed yearly by a registrar |

**A domain is an extra purchase and has not been approved.** Without one there is no email to members.

## Assumptions
300 members, 8 games a month, 10,000 page views a month, under 1,500 emails a month.

| Service | Free plan | Workers Paid ($5) includes | Above that |
|---|---|---|---|
| Static files | Unlimited | Unlimited | – |
| Worker requests | 100,000 a day | 10 million a month | $0.30 per million |
| CPU | 10 ms per request | 30 million ms a month | $0.02 per million ms |
| D1 rows read | 5 million a day | 25 billion a month | $0.001 per million |
| D1 rows written | 100,000 a day | 50 million a month | $1.00 per million |
| D1 storage | 5 GB | 5 GB | $0.75 per GB |
| Email to members | Not available | 3,000 a month | $0.35 per 1,000 |
| R2 storage | 10 GB | – | $0.0185 per GB |
| Build minutes | 3,000 a month | 6,000 a month | $0.005 per minute |

## To check on staging
The free plan allows 10 ms of CPU per request. Login code is heavier than static files, and its CPU time on Cloudflare has **not been measured yet**. If it goes over, accounts need the $5 plan even without email.

## Keeping it low
- Polling is the main risk: 100 open tabs asking every 45 seconds make 192,000 requests a day, above the free limit. The new API will use a short shared cache and refresh less often when no registration is open.
- Every list query needs an index, because D1 bills rows scanned, not rows returned.
- In Cloudflare, open **Billing** and add usage notifications before switching to the paid plan.

Sources: [Workers](https://developers.cloudflare.com/workers/platform/pricing/) · [Email](https://developers.cloudflare.com/email-service/platform/pricing/) · [Builds](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/)
