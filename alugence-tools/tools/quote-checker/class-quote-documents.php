<?php
/**
 * Uploaded quotes: type checks, private storage and text extraction.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Quote_Documents {

	const MAX_BYTES = 10485760; // 10 MB.
	const MAX_PAGES = 30;
	const MAX_CHARS = 60000;
	const MIN_CHARS = 100;

	/** Limits on what a DOCX may expand to, to stop zip bombs. */
	const MAX_ZIP_ENTRIES = 3000;
	const MAX_UNZIPPED    = 104857600; // 100 MB claimed across the whole file.
	const MAX_XML         = 20971520;  // 20 MB actually read from the main document.

	/* ---------------------------------------------------------------- Storage */

	/**
	 * Private folder outside the web root, or '' if none is available.
	 * Set ALUGENCE_PRIVATE_DIR in wp-config.php to choose one.
	 */
	public static function dir() {
		$options = defined( 'ALUGENCE_PRIVATE_DIR' )
			? array( (string) ALUGENCE_PRIVATE_DIR )
			: array( dirname( untrailingslashit( ABSPATH ) ) . '/alugence-private', untrailingslashit( get_temp_dir() ) . '/alugence-private-' . substr( hash( 'sha256', ABSPATH ), 0, 12 ) );
		foreach ( $options as $dir ) {
			// phpcs:disable WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions
			if ( ! @is_dir( $dir ) && ! @mkdir( $dir, 0700, true ) ) {
				continue;
			}
			$real = @realpath( $dir );
			if ( $real && @is_writable( $real ) && ! self::is_public( $real ) ) {
				return $real;
			}
			// phpcs:enable
		}
		return '';
	}

	private static function is_public( $dir ) {
		$roots = array( ABSPATH, WP_CONTENT_DIR );
		if ( ! empty( $_SERVER['DOCUMENT_ROOT'] ) ) {
			$roots[] = sanitize_text_field( wp_unslash( $_SERVER['DOCUMENT_ROOT'] ) );
		}
		foreach ( $roots as $root ) {
			$root = realpath( $root );
			if ( $root && 0 === strpos( trailingslashit( $dir ), trailingslashit( $root ) ) ) {
				return true;
			}
		}
		return false;
	}

	/** Save bytes under a random name. Returns the path, or ''. */
	public static function store( $bytes, $kind ) {
		$dir = self::dir();
		if ( ! $dir ) {
			return '';
		}
		$path = $dir . '/' . bin2hex( random_bytes( 16 ) ) . '.' . $kind;
		// phpcs:disable WordPress.WP.AlternativeFunctions
		if ( strlen( $bytes ) !== file_put_contents( $path, $bytes ) ) {
			self::delete( $path );
			return '';
		}
		chmod( $path, 0600 );
		// phpcs:enable
		return $path;
	}

	public static function delete( $path ) {
		// Only ever remove files this class could have made.
		if ( $path && preg_match( '#/[a-f0-9]{32}\.(pdf|docx|txt)$#', $path ) && is_file( $path ) ) {
			unlink( $path ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		}
	}

	/** Remove uploads older than $age seconds, whatever happened to their job. */
	public static function sweep( $age ) {
		$dir = self::dir();
		foreach ( $dir ? (array) glob( $dir . '/*.{pdf,docx,txt}', GLOB_BRACE ) : array() as $path ) {
			if ( filemtime( $path ) < time() - $age ) {
				self::delete( $path );
			}
		}
	}

	/* ---------------------------------------------------------------- Checks at upload time */

	/**
	 * Work out what a file really is and whether we accept it.
	 *
	 * @param string $bytes File contents.
	 * @return array|WP_Error kind, pages (estimate), chars.
	 */
	public static function inspect( $bytes ) {
		if ( strlen( $bytes ) > self::MAX_BYTES ) {
			return self::problem( 'That file is over 10 MB. Try a smaller version, or paste the text.' );
		}
		if ( false !== strpos( substr( $bytes, 0, 1024 ), '%PDF-' ) ) {
			return self::inspect_pdf( $bytes );
		}
		if ( 0 === strpos( $bytes, "PK\x03\x04" ) ) {
			$text = self::docx_text( $bytes );
			return is_wp_error( $text ) ? $text : self::inspect_text( $text, 'docx' );
		}
		if ( 0 === strpos( $bytes, "\xD0\xCF\x11\xE0" ) ) {
			return self::problem( 'That looks like an older Word file or one with a password. Save it as a DOCX or PDF without a password, or paste the text.' );
		}
		return self::problem( 'We can only read PDF and DOCX files. You can also paste the text.' );
	}

	public static function inspect_text( $text, $kind = 'txt' ) {
		$chars = mb_strlen( trim( $text ) );
		if ( $chars < self::MIN_CHARS ) {
			return self::problem( 'There isn\'t enough text to check. Please add the whole quote.' );
		}
		if ( $chars > self::MAX_CHARS ) {
			return self::problem( 'That\'s over 60,000 characters. Try sending the main sections only.' );
		}
		return array(
			'kind'  => $kind,
			'pages' => 0,
			'chars' => $chars,
		);
	}

	private static function inspect_pdf( $bytes ) {
		if ( preg_match( '/\/Encrypt\s*(\d+\s+\d+\s+R|<<)/', $bytes ) ) {
			return self::problem( 'That PDF is password protected or locked. Save an unlocked copy, or paste the text.' );
		}
		$pages = self::pdf_page_count( $bytes );
		if ( $pages < 1 ) {
			return self::problem( 'We couldn\'t read that PDF. Try saving it again, or paste the text.' );
		}
		if ( $pages > self::MAX_PAGES ) {
			return self::problem( 'That PDF has more than 30 pages. Send the main sections only, or paste the text.' );
		}
		return array(
			'kind'  => 'pdf',
			'pages' => $pages,
			'chars' => 0,
		);
	}

	/**
	 * Quick page count without parsing the whole file. The job counts tokens
	 * before it spends anything, so a file that lies about its length still can't
	 * cost more than we reserved.
	 */
	public static function pdf_page_count( $bytes ) {
		$pattern = '/\/Type\s*\/Page(?![a-zA-Z])/';
		$count   = preg_match_all( $pattern, $bytes );
		// Newer PDFs keep page objects inside compressed object streams.
		$offset = 0;
		$total  = 0;
		while ( preg_match( '/\/Type\s*\/ObjStm\b/', $bytes, $m, PREG_OFFSET_CAPTURE, $offset ) ) {
			$start = strpos( $bytes, 'stream', $m[0][1] );
			$end   = false === $start ? false : strpos( $bytes, 'endstream', $start );
			if ( false === $end ) {
				break;
			}
			$from = $start + 6;
			$from += "\r\n" === substr( $bytes, $from, 2 ) ? 2 : 1;
			$data  = @gzuncompress( rtrim( substr( $bytes, $from, $end - $from ), "\r\n" ), 4194304 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			if ( false !== $data ) {
				$count += preg_match_all( $pattern, $data );
				$total += strlen( $data );
			}
			if ( $total > 33554432 ) {
				break;
			}
			$offset = $end;
		}
		return (int) $count;
	}

	/* ---------------------------------------------------------------- Text extraction */

	/**
	 * Text of a DOCX, read straight from the zip without unpacking it.
	 *
	 * @param string $bytes File contents.
	 * @return string|WP_Error
	 */
	public static function docx_text( $bytes ) {
		$unreadable = self::problem( 'We couldn\'t read that file as a Word document. Try saving it as a PDF, or paste the text.' );
		if ( ! class_exists( 'ZipArchive' ) || ! class_exists( 'XMLReader' ) ) {
			return $unreadable;
		}
		$temp = self::store( $bytes, 'docx' ); // ZipArchive needs a real file.
		if ( ! $temp ) {
			return $unreadable;
		}
		$zip = new ZipArchive();
		try {
			if ( true !== $zip->open( $temp, ZipArchive::RDONLY ) ) {
				return $unreadable;
			}
			if ( $zip->numFiles > self::MAX_ZIP_ENTRIES ) {
				return $unreadable;
			}
			$claimed = 0;
			$types   = '';
			for ( $i = 0; $i < $zip->numFiles; $i++ ) {
				$stat = $zip->statIndex( $i );
				if ( ! $stat || ! empty( $stat['encryption_method'] ) ) {
					return $unreadable;
				}
				$claimed += $stat['size'];
				if ( preg_match( '/vbaProject|vbaData|\.bin$/i', $stat['name'] ) && false !== stripos( $stat['name'], 'vba' ) ) {
					return self::problem( 'That file contains macros. Save it as a normal DOCX or PDF, or paste the text.' );
				}
			}
			if ( $claimed > self::MAX_UNZIPPED ) {
				return $unreadable;
			}
			$types = self::zip_read( $zip, '[Content_Types].xml', 1048576 );
			if ( false === $types || false === strpos( $types, 'wordprocessingml' ) || false !== stripos( $types, 'macroEnabled' ) ) {
				return false !== $types && false !== stripos( $types, 'macroEnabled' )
					? self::problem( 'That file contains macros. Save it as a normal DOCX or PDF, or paste the text.' )
					: $unreadable;
			}
			$text = '';
			foreach ( array( 'word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml' ) as $part ) {
				$xml = self::zip_read( $zip, $part, self::MAX_XML );
				if ( false === $xml ) {
					if ( 'word/document.xml' === $part ) {
						return $unreadable;
					}
					continue;
				}
				$body = self::word_xml_text( $xml );
				if ( false === $body ) {
					return $unreadable;
				}
				$text .= $body . "\n";
			}
			return trim( $text );
		} finally {
			if ( $zip->filename ) {
				$zip->close();
			}
			self::delete( $temp );
		}
	}

	/** Read one zip entry, stopping at a hard limit whatever size it claims to be. */
	private static function zip_read( ZipArchive $zip, $name, $limit ) {
		$stream = $zip->getStream( $name );
		if ( ! $stream ) {
			return false;
		}
		$data = stream_get_contents( $stream, $limit + 1 );
		fclose( $stream ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		return false === $data || strlen( $data ) > $limit ? false : $data;
	}

	/** Visible text from WordprocessingML. No DTDs, no entities, no network. */
	private static function word_xml_text( $xml ) {
		// Word never writes a DTD, so any DOCTYPE is hostile. UTF-16 could hide one, so insist on UTF-8.
		if ( false !== stripos( $xml, '<!DOCTYPE' ) || false !== stripos( $xml, '<!ENTITY' ) || ! mb_check_encoding( $xml, 'UTF-8' ) || false !== strpos( $xml, "\0" ) ) {
			return false;
		}
		$reader   = new XMLReader();
		$previous = libxml_use_internal_errors( true );
		if ( ! $reader->XML( $xml, 'UTF-8', LIBXML_NONET | LIBXML_COMPACT ) ) {
			libxml_use_internal_errors( $previous );
			return false;
		}
		$ns   = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
		$text = '';
		while ( @$reader->read() ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			$is_word = $ns === $reader->namespaceURI || false !== strpos( (string) $reader->namespaceURI, 'purl.oclc.org/ooxml/wordprocessingml' );
			if ( ! $is_word ) {
				continue;
			}
			if ( XMLReader::ELEMENT === $reader->nodeType ) {
				if ( 't' === $reader->localName ) {
					$text .= $reader->readString();
				} elseif ( 'tab' === $reader->localName ) {
					$text .= "\t";
				} elseif ( 'br' === $reader->localName ) {
					$text .= "\n";
				}
			} elseif ( XMLReader::END_ELEMENT === $reader->nodeType && in_array( $reader->localName, array( 'p', 'tc' ), true ) ) {
				$text .= 'p' === $reader->localName ? "\n" : "\t";
			}
		}
		$failed = libxml_get_last_error();
		libxml_clear_errors();
		libxml_use_internal_errors( $previous );
		$reader->close();
		return $failed && LIBXML_ERR_FATAL === $failed->level ? false : $text;
	}

	/**
	 * Text of each PDF page, 1-indexed. Pages without text (scans) are ''.
	 *
	 * @param string $bytes      File contents.
	 * @param int    $page_count Page count from inspect(), used if parsing fails.
	 * @return array
	 */
	public static function pdf_pages( $bytes, $page_count ) {
		$blank = array_fill( 1, max( 1, (int) $page_count ), '' );
		spl_autoload_register( array( __CLASS__, 'autoload_pdf' ) );
		try {
			$config = new \Smalot\PdfParser\Config();
			$config->setRetainImageContent( false );
			$config->setDecodeMemoryLimit( 33554432 );
			$parser = new \Smalot\PdfParser\Parser( array(), $config );
			$out    = array();
			foreach ( $parser->parseContent( $bytes )->getPages() as $i => $page ) {
				try {
					$out[ $i + 1 ] = (string) $page->getText();
				} catch ( \Throwable $e ) {
					$out[ $i + 1 ] = '';
				}
			}
			return $out ? $out : $blank;
		} catch ( \Throwable $e ) {
			return $blank; // Treated as a scan: quotes are labelled rather than checked.
		}
	}

	public static function autoload_pdf( $class ) {
		if ( 0 === strpos( $class, 'Smalot\\PdfParser\\' ) ) {
			$file = ALUGENCE_TOOLS_DIR . 'vendor/pdfparser/src/' . str_replace( '\\', '/', $class ) . '.php';
			if ( is_file( $file ) ) {
				require_once $file;
			}
		}
	}

	private static function problem( $message ) {
		return new WP_Error( 'alugence_file', $message, array( 'status' => 422 ) );
	}
}
