-- The bucket was created without a size limit of its own, so it inherited the
-- project default and the number lived nowhere in the repository. This writes
-- the limit down where it can be read: 50 MB per object, which is the number he
-- chose and the project's own limit.
--
-- A brochure larger than 50 MB is never uploaded whole. It is parsed in the
-- browser and only the page images, renders, master plan and floor plans are
-- uploaded, each far below this ceiling. A file that already fits is stored as
-- it is; one that does not is stored as a compressed copy, and the UI says so.
update storage.buckets
set file_size_limit = 52428800, -- 50 MB
    allowed_mime_types = array[
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/svg+xml'
    ]
where id = 'unit-offer-assets';

-- Read back, so applying this says what it did instead of returning silently.
select id, file_size_limit, allowed_mime_types from storage.buckets where id = 'unit-offer-assets';
