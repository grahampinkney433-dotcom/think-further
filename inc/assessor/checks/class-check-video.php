<?php
/**
 * URL Assessor check: checks a video with VideoObject markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Video extends Tf_Assess_Check {

	public $name  = 'Video';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$video = $ctx->q( '//video' )->length;
		$embed = 0;
		foreach ( $ctx->q( '//iframe[@src]|//iframe[@data-src]' ) as $f ) {
			if ( preg_match( '#youtube(-nocookie)?\.com|youtu\.be|vimeo\.com|wistia|brightcove|jwplayer|vidyard|loom\.com#i', $f->getAttribute( 'src' ) . $f->getAttribute( 'data-src' ) ) ) {
				$embed++;
			}
		}
		$schema = $ctx->nodes_of( array( 'VideoObject' ) );
		$chapters = false;
		foreach ( $schema as $v ) {
			if ( ! empty( $v['hasPart'] ) ) {
				$chapters = true;
			}
		}
		$transcript = self::text_has( $ctx, '/\btranscript\b/i' ) || $ctx->q( '//track[@kind="captions" or @kind="subtitles"]' )->length;
		$found = ( $video + $embed ? self::plural( $video + $embed, 'video' ) : 'No video' ) . ' · ' . ( $schema ? 'VideoObject markup' . ( $chapters ? ' with chapters' : '' ) : 'no VideoObject markup' ) . ' · ' . ( $transcript ? 'transcript or captions found' : 'no transcript found' );
		if ( ! $video && ! $embed ) {
			return self::r( $schema ? 'warn' : 'fail', $found, 'No video in the raw HTML. If it loads with JavaScript, make sure the player and its markup are in the page.' );
		}
		if ( ! $schema || ! $transcript ) {
			return self::r( 'warn', $found, ( $schema ? '' : 'Add VideoObject markup (name, thumbnailUrl, uploadDate). ' ) . ( $transcript ? '' : 'Add a text transcript so search engines and AI tools can read the content.' ) );
		}
		return self::r( 'pass', $found, '' );
	}
}
