/**
 * Supported image MIME types for Jira attachment downloads
 */
export const SUPPORTED_IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
] as const;

export type SupportedImageType = (typeof SUPPORTED_IMAGE_TYPES)[number];

/**
 * Checks if a MIME type is a supported image type
 */
export function isSupportedImageType(mimeType: string): mimeType is SupportedImageType {
  return SUPPORTED_IMAGE_TYPES.includes(mimeType as SupportedImageType);
}

/**
 * Gets the normalized MIME type for MCP ImageContent
 * MCP supports: image/jpeg, image/png, image/gif, image/webp
 */
export function getMcpImageMimeType(mimeType: string): string {
  // Normalize common variations
  if (mimeType === 'image/jpg') {
    return 'image/jpeg';
  }
  // SVG is not directly supported by MCP ImageContent, but we can still include it
  // as text or handle it separately if needed
  return mimeType;
}

/**
 * Default configuration for image downloads
 */
export const IMAGE_DOWNLOAD_DEFAULTS = {
  maxSizeMB: 5,
  maxImagesPerTicket: 10,
} as const;
