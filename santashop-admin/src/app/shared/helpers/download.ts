/** Keep the URL alive until the browser has queued the download. */
export function downloadText(filename: string, text: string, type: string): void {
	const link = document.createElement('a');
	const url = URL.createObjectURL(new Blob([text], { type }));
	try {
		link.href = url;
		link.download = filename;
		link.click();
	} finally {
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
}
