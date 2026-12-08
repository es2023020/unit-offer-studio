-- A brochure is a print-ready PDF and they run to tens of megabytes. The bucket
-- was created without a size limit, so it inherited the project default (50 MB
-- on the free plan), and a brochure larger than that was refused at the storage
-- layer with "The object exceeded the maximum allowed size" after the whole file
-- had been sent.
--
-- This raises the per-bucket limit. It cannot go above the project's global
-- limit, which is set in the dashboard (Storage > Settings > Upload file size
-- limit); a bucket limit above it is accepted here and still enforced by the
-- global one, so the global limit has to be raised to the same number.
update storage.buckets
set file_size_limit = 209715200, -- 200 MB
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
