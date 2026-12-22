# OccAIsion

Multi-platform resale listing preparation context for Swiss and German second-hand marketplaces. Covers draft curation, media sanitization, market price research, localized copy generation, and assisted listing submission.

## Core Listing Model

**Draft**:
The central listing aggregate representing a single item prepared for sale. Holds product identity, seller notes, lifecycle status, **Image Assets**, **Price Analysis**, and one **Listing** per **Target Platform**.
_Avoid_: Ad, post, item record

**Listing**:
The **Target Platform**-specific title, description, category suggestion, **Condition**, price, shipping, and **Legal Disclaimer** derived from a **Draft**.
_Avoid_: Platform draft, variant

**Target Platform**:
A supported marketplace destination for publishing a **Listing**: Swiss (Ricardo.ch, Tutti.ch) or German (eBay.de, Kleinanzeigen.de).
_Avoid_: Channel, marketplace site

**Image Asset**:
An uploaded item photograph associated with a **Draft**, stripped of camera metadata and tracked across derived **Image Variants**.
_Avoid_: Upload, photo file

**Image Variant**:
A derived visual form of an **Image Asset**: *Optimized* (cleaned original for display), *AI* (reduced for inference privacy), *Cutout* (isolated subject on neutral background), or *Blurred* (sharp subject with softened background).
_Avoid_: Thumbnail, filter

**Offer Type**:
The sale format on auction marketplaces: *Auction* or *Fixed Price*.
_Avoid_: Sale mode

**Price Type**:
The pricing indicator on classifieds marketplaces: *Negotiable* (`VB` / `VHB`) or *Fixed*.
_Avoid_: Pricing mode

**Condition**:
The standardized item state shared across **Target Platforms**: *New*, *Like New*, *Used*, or *Defective*.

**Shipping Preset**:
A predefined domestic Swiss (CHF) or German (EUR) parcel/letter tariff, or a pickup-only option.
_Avoid_: Postage template

**Legal Disclaimer**:
The mandatory private-sale liability clause appended to a **Listing** description according to its **Target Platform** jurisdiction (Swiss or German).

## Pricing & Research

**Market Source**:
An external marketplace or price-comparison site queried for used or new reference prices (currently eBay.de completed/sold, Kleinanzeigen.de, Idealo.de, Ricardo.ch, Toppreise.ch, Digitec/Galaxus, and Tutti.ch).
_Avoid_: Scraper target, price site

**Price Analysis**:
The aggregated **Market Source** statistics, currency-normalized ranges, reasoning, and recommended listing prices attached to a **Draft**.
_Avoid_: Valuation, estimate

**Verification Link**:
A direct search URL for a **Market Source** allowing manual visual inspection of the underlying market results.
_Avoid_: Check URL, reference link

## Access & Extension

**Pairing Token**:
The local authorization secret granting the browser extension access to backend resources.
_Avoid_: Session key, API key

**Pairing Code**:
A short-lived, single-use numeric code authorizing initial exchange of the **Pairing Token** with the browser extension.
_Avoid_: PIN, OTP

**Smart-Panel**:
The floating assistant injected by the browser extension onto **Target Platform** listing-creation pages for step-by-step autofill and one-click copy fallbacks.
_Avoid_: Sidebar, overlay, popup
