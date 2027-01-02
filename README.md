## HK Vision

* https://vision.hossainkhan.com/

### Android Wallpaper Plugin
Some of the vision's featured pictures are available via [Muzei](https://play.google.com/store/apps/details?id=net.nurik.roman.muzei) Android Live wallpaper app.

[![](https://lh3.googleusercontent.com/qF9r3ZjtgG-qyHdmjecArtKiulz1gmwL_xl9R3_fzk6igSeoN0wYbJSKEX5d_fxJRwYZJpHbqcLB3i9atl-9dOfUl9an7U43TfZ9PtQ=s0)](https://play.google.com/store/apps/details?id=com.hossainkhan.vision)

### REST API & Home Curation
All public projects, blog posts, static pages, structured EXIF metadata, extracted quotes, galleries, and WebP variants are automatically published via a Cloudflare Workers API on merge to `main` (items marked `api_exclude: true` are omitted from the public API and feeds):

- **Base URL:** `https://vision-api.hossainkhan.com/api/v1`
- **Interactive Docs (Scalar):** `https://vision-api.hossainkhan.com/docs`
- **Curator Portal (Studio):** `https://vision-api.hossainkhan.com/studio`
- **RSS 2.0 Feed (no auth):** `https://vision-api.hossainkhan.com/api/v1/feed.xml` (`?type=project|post|all`, default `project`)
- **JSON Feed 1.1 (no auth):** `https://vision-api.hossainkhan.com/api/v1/feed.json` (`?type=project|post|all`, default `project`)
- **OpenAPI 3.1 Spec:** `https://vision-api.hossainkhan.com/api/v1/openapi.json`
- **Legacy Feed:** `https://vision.hossainkhan.com/photos.json`

To curate the **Featured Exhibition** hero item and **Virtual Rooms** shelf served by `GET /api/v1/home`, edit [`_data/curation.json`](_data/curation.json) and merge to `main`. See [`api/README.md`](api/README.md#server-driven-curation-_datacurationjson) for full instructions (`pinned`, `daily_rotation`, `newest`, `focal_point`, and `virtual_rooms`), [`_data/README.md`](_data/README.md) for data files, and [`AGENTS.md`](AGENTS.md) for site structure and publishing conventions.


### ⚠️ NOTE: Before you fork this repo/website

> [!CAUTION]
> This is a licensed site. You have to purchase a license from [jekyllthemes.io](https://jekyllthemes.io/theme/duet-portfolio-jekyll-theme) before you can legally use this theme.

### Demo
![H.K. vision - experience the world through my eyes](https://github.com/hossain-khan/vision.hossainkhan.com/assets/99822/c33200d6-f9c4-4c28-a5a8-580f51feda9d)

### Local Development

This is based on Jekyll. Follow instruction from Jekyll to install it. 
Check out the project and run following command to test the site:

#### macOS

This project targets **Ruby 3.2+**. Using [`rbenv`](https://github.com/rbenv/rbenv) (recommended) avoids permission issues with macOS system Ruby:

```sh
brew update
brew install rbenv

# Install a Ruby version (3.2+)
rbenv install 3.3.6
rbenv global 3.3.6

# Setup ruby env path in ~/.zshrc
export PATH="$HOME/.rbenv/bin:$PATH"
eval "$(rbenv init -)"

# Install Bundler and this site's dependencies
gem install bundler
bundle install

# Build the static site locally
bundle exec jekyll build

# Preview site at http://127.0.0.1:4000/
bundle exec jekyll serve
```

> If you prefer user-local gems without `rbenv`, set `export GEM_HOME="$HOME/.gem" && export PATH="$HOME/.gem/bin:$PATH"` before running `bundle install` or `bundle exec jekyll`.

#### Ubuntu Linux
```sh
# Install Ruby and other dependencies
sudo apt-get update
sudo apt-get install ruby-full build-essential zlib1g-dev

# Install Bundler and Jekyll
sudo gem install bundler jekyll

# This command will install all the dependencies specified in the Gemfile of your Jekyll project.
sudo bundle install

# Build the static site locally
bundle exec jekyll build

# Preview site at http://127.0.0.1:4000/
bundle exec jekyll serve
```

#### GitHub Codespaces
If you're running this in GitHub Codespaces, the environment comes with RVM (Ruby Version Manager) pre-installed with Ruby 3.4+. Follow these steps:

```sh
# Check your Ruby version (should be 3.4+)
ruby -v

# DO NOT use 'sudo' with gem/bundle commands in Codespaces
# This will use the correct RVM Ruby installation

# Install Bundler and Jekyll (without sudo)
gem install bundler jekyll

# If you get permission errors, fix RVM ownership:
sudo chown -R codespace:rvm /usr/local/rvm/gems/ruby-3.4.1

# Install project dependencies
bundle install

# Build the static site locally
bundle exec jekyll build

# Preview site (use --host 0.0.0.0 for Codespaces port forwarding)
bundle exec jekyll serve --host 0.0.0.0
```

**Note**: The Gemfile already includes Ruby 3.4+ compatibility gems (`base64`, `logger`, `csv`, `bigdecimal`). If you encounter OpenSSL errors with `sudo gem install`, it's because `sudo` uses a different Ruby installation without OpenSSL support. Always use RVM's Ruby (without `sudo`) in Codespaces.

#### Testing, WebP Optimization & API Checks (Node.js 20+)

```sh
# Install Playwright & axe-core test dependencies
npm ci

# Generate responsive 800w/1600w WebP variants & update _data/image_variants.json (requires cwebp)
# macOS: brew install webp | Ubuntu: sudo apt install webp
npm run optimize:images

# Run static link/asset checks and Playwright E2E/SEO/a11y suite (after jekyll build)
npm test

# Build API snapshot, validate schema, run node:test & OpenAPI drift check
npm run test:api

# Validate legacy photos.json against photos-schema.json (if modified)
ajv validate -s photos-schema.json -d photos.json
```
