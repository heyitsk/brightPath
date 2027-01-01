import { index, route, type RouteConfig } from '@react-router/dev/routes'

export default [
  index('routes/home.tsx'),
  route('neet-rank-predictor', 'routes/rank-predictor.tsx'),
  route('college-finder', 'routes/college-finder.tsx'),
  route('compare', 'routes/compare.tsx'),
  route('colleges', 'routes/colleges.tsx'),
  route('colleges/:slug', 'routes/college.tsx'),
  route('mbbs-abroad/:country', 'routes/country.tsx'),
  route('neet-counselling/:state', 'routes/state.tsx'),
  route('news', 'routes/news.tsx'),
  route('news/:slug', 'routes/news-item.tsx'),
  route('privacy', 'routes/privacy.tsx'),
  // Staff-written pages and guides; addresses from src/data/page-paths.ts.
  route('about', 'routes/about.tsx'),
  route('contact', 'routes/contact.tsx'),
  route('how-we-check', 'routes/how-we-check.tsx'),
  route('neet', 'routes/guides.tsx'),
  route('neet/:slug', 'routes/guide.tsx'),
  // Files for search engines (resource routes, no page). Above ':slug', which would catch them.
  route('sitemap.xml', 'routes/sitemap.tsx'),
  route('robots.txt', 'routes/robots.tsx'),
  // A legal page (terms, grievance officer…). Every fixed address above and below ranks before it.
  route(':slug', 'routes/legal-page.tsx'),
  // Admin: client-only (clientLoader/clientAction), never server rendered beyond the fallback.
  route('admin/login', 'routes/admin/login.tsx'),
  route('admin/logout', 'routes/admin/logout.tsx'),
  route('admin', 'routes/admin/layout.tsx', [
    index('routes/admin/home.tsx'),
    route('change-password', 'routes/admin/change-password.tsx'),
    // ADMIN-only sections. Static paths rank above ':section' below.
    route('users', 'routes/admin/users.tsx'),
    route('users/new', 'routes/admin/users-new.tsx'),
    route('users/:id', 'routes/admin/users-edit.tsx'),
    route('users/:id/status', 'routes/admin/users-status.tsx'),
    route('users/:id/reset-password', 'routes/admin/users-reset.tsx'),
    route('settings', 'routes/admin/settings.tsx'),
    route('settings/:key', 'routes/admin/settings-edit.tsx'),
    route('disclaimers', 'routes/admin/disclaimers.tsx'),
    route('disclaimers/:key', 'routes/admin/disclaimers-edit.tsx'),
    route('audit-logs', 'routes/admin/audit-logs.tsx'),
    route('homepage', 'routes/admin/homepage.tsx'),
    route('neet', 'routes/admin/neet-years.tsx'),
    route('neet/new', 'routes/admin/neet-new.tsx'),
    route('neet/:year', 'routes/admin/neet-year.tsx'),
    route('neet/:year/delete', 'routes/admin/neet-delete.tsx'),
    route('neet/:year/cutoffs', 'routes/admin/neet-cutoffs.tsx'),
    route('neet/:year/distribution', 'routes/admin/neet-distribution.tsx'),
    route('neet/:year/preview', 'routes/admin/neet-preview.tsx'),
    route('neet/:year/publish', 'routes/admin/neet-publish.tsx'),
    route('colleges', 'routes/admin/colleges.tsx'),
    route('colleges/new', 'routes/admin/colleges-new.tsx'),
    route('colleges/mark-ready', 'routes/admin/colleges-ready.tsx'),
    route('colleges/:id', 'routes/admin/college-edit.tsx'),
    route('colleges/:id/delete', 'routes/admin/college-delete.tsx'),
    route('fx-rates', 'routes/admin/fx-rates.tsx'),
    route('imports', 'routes/admin/imports.tsx'),
    route('imports/:id', 'routes/admin/import.tsx'),
    // Student enquiries (COUNSELLOR and ADMIN).
    route('enquiries', 'routes/admin/enquiries.tsx'),
    route('enquiries/:id', 'routes/admin/enquiry.tsx'),
    // News review (any staff). Under /admin/news: /admin/sources is the college data sources section.
    route('news', 'routes/admin/news.tsx'),
    // News sources (EDITOR and ADMIN). Above 'news/:id', or "sources" would be read as a notice id.
    route('news/sources', 'routes/admin/news-sources.tsx'),
    route('news/sources/new', 'routes/admin/news-source-new.tsx'),
    route('news/sources/:id', 'routes/admin/news-source.tsx'),
    route('news/sources/:id/delete', 'routes/admin/news-source-delete.tsx'),
    route('news/:id', 'routes/admin/news-item.tsx'),
    // A country's edit page also holds its public country page and FAQs. Above ':section/:id'.
    route('countries/:id', 'routes/admin/country-edit.tsx'),
    // A state's counselling page and its FAQs (any staff may read; EDITOR and ADMIN may change it).
    route('states/:id/page', 'routes/admin/state-page.tsx'),
    // Site pages and NEET guides (EDITOR and ADMIN). Above ':section'.
    route('pages', 'routes/admin/pages.tsx'),
    route('pages/new', 'routes/admin/pages-new.tsx'),
    route('pages/:id', 'routes/admin/page-edit.tsx'),
    route('pages/:id/delete', 'routes/admin/page-delete.tsx'),
    // One set of pages for every CRUD section (states, countries, sources, nmc-notices).
    route(':section', 'routes/admin/section-list.tsx'),
    route(':section/new', 'routes/admin/section-new.tsx'),
    route(':section/:id', 'routes/admin/section-edit.tsx'),
    route(':section/:id/delete', 'routes/admin/section-delete.tsx'),
  ]),
] satisfies RouteConfig
