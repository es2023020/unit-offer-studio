-- What each brochure page says, kept with the page it came from.
--
-- The import already reads every page's text: it is what maps a page onto its spread
-- in the proposal sequence and what fills the project's tagline and overview. Then it
-- was thrown away, because a brochure page was only ever stored as its rendered image.
-- So a spread with no page of its own had nothing to print but whatever had been typed
-- into it by hand, and a page whose brochure plate carried its words as pixels could
-- never be quoted as text.
--
-- Additive and nullable: existing rows keep NULL, which means "this page's text has not
-- been read yet", and nothing existing is rewritten. The import writes it from now on;
-- a project imported before this column arrived reads back NULL and says so rather than
-- printing an empty spread.
alter table public.brochure_pages
  add column if not exists text text;

comment on column public.brochure_pages.text is
  'The page''s own text, as extracted from the brochure on import. NULL means it has not been read yet, not that the page is blank.';
