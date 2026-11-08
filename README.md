# fia-test-web-cloudfront

A small static site (plain HTML/CSS/JS, no build step), hosted on S3 + CloudFront.

## Deploy

Private S3 bucket + CloudFront Origin Access Control (no static-website-hosting
mode, no custom domain):

```
aws s3 sync . s3://fia-test-web-cloudfront-821788677871/ --exclude ".git/*" --delete
aws cloudfront create-invalidation --distribution-id EYRDYX9BP9YNQ --paths "/*"
```

Live URL: **https://d3j616vws7mkty.cloudfront.net**
