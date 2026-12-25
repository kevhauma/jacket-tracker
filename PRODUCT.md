# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person: the owner of a handful of self-hosted sites, reading the dashboard on their own LAN, on desktop and phone.

## Product Purpose

Shows how the owner's sites are used without a third-party analytics service. The first question it answers is who
visits and what they read. API health comes second.

## Positioning

Self-made and self-hosted: one Node process and one SQLite file. It stores no IPs, cookies, countries or unique visitors.

## Operating Context

- Opened on the private port, LAN only, no login.
- Views are bookmarkable: site and range live in the URL query.

## Capabilities and Constraints

- What the dashboard shows: DESIGN.md § Dashboard.
- Visitors are not counted, only page views. Never label a number "visitors".
- Events are kept for 12 months. Bots are stored as daily counts per site and path, so other filters cannot apply to them.
- Terms: page view, API call, bot hit, site, route, referrer.

## Brand Commitments

- Name: jacket, lower case.

## Evidence on Hand

- No real data in the repository. Design mockups use synthetic numbers and say so.

## Product Principles

- Traffic leads, API health follows.
- Every current function survives a redesign.
- Phone and desktop are both designed, not one shrunk into the other.
