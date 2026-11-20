ALTER TABLE guidance_content_assets
  DROP CONSTRAINT guidance_content_assets_type,
  ADD CONSTRAINT guidance_content_assets_type
    CHECK ("contentType" IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'text/html')),
  ADD CONSTRAINT guidance_content_assets_html_size
    CHECK ("contentType" <> 'text/html' OR "sizeBytes" <= 5242880);
