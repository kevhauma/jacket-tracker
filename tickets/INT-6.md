# INT-6 · nye-quiz: script tag, only if it goes live

**Priority:** P3 · **Area:** Integration · **Type:** Feature

## User story

As the owner, I want page views for nye-quiz once it is public, so I see whether people play it.

## Description

DESIGN.md § Sites: static, script tag in `index.html`, only if it goes live. Same as [INT-5](INT-5.md).

## Acceptance criteria

- [ ] Script tag in [nye-quiz/index.html](../../nye-quiz/index.html), plus a `sites.json` entry.
- [ ] A page view lands in jacket.

## Resolution

Won't do: nye-quiz is not meant to go live. It runs on a laptop on the TV at the party (nye-quiz
PRODUCT.md), with no site to track. Reopen if that changes; the swap `jacket` Vite plugin (INT-5) ports as-is.
