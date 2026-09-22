// Converts a display name into a filename-safe card id slug.
// "Holy Wrath" -> "holy_wrath"
export function slugify(name: string): string {
	return name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '')
}
