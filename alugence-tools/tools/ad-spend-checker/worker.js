// Reads the file off the main thread. The parser's address arrives with the message so it stays versioned.
self.onmessage = async ({ data }) => {
	const { FileError, readExport } = await import(data.parserUrl);
	try {
		self.postMessage({ file: readExport(data.buffer, data.mapping) });
	} catch (e) {
		self.postMessage({ error: e instanceof FileError ? e.message : "We couldn't read that file. Please check it's the search terms report in CSV format." });
	}
};
