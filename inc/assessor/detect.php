<?php
/**
 * URL Assessor: suggest the sector and page type from the fetched page.
 *
 * Order: structured data types, then URL path words, then og:type.
 * The visitor can always override the suggestion.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

/**
 * @return array [ 'sector' => string, 'page_type' => string, 'signals' => string[] ]
 */
function tf_assess_detect( Tf_Assess_Context $ctx ) {
	$types   = $ctx->types();
	$path    = strtolower( (string) parse_url( $ctx->url(), PHP_URL_PATH ) );
	$has     = function ( array $want ) use ( $types ) {
		return (bool) array_intersect( $want, $types );
	};
	$signals = array();
	$pick    = null;

	// 1. Structured data (a pricing URL wins over Product markup, which SaaS sites often use for plans).
	if ( preg_match( '#/(pricing|plans)\b#', $path ) && ! preg_match( '/\b(add to (cart|basket|bag))\b/i', $ctx->text() ) ) {
		$pick      = array( 'saas', 'pricing' );
		$signals[] = 'Pricing URL (' . Tf_Assess_Context::cut( $path, 50 ) . ')';
	} elseif ( $has( array( 'Product', 'ProductGroup' ) ) ) {
		$pick      = array( 'ecommerce', 'product' );
		$signals[] = 'Product structured data';
	} elseif ( $has( array( 'NewsArticle', 'ReportageNewsArticle', 'AnalysisNewsArticle', 'LiveBlogPosting' ) ) ) {
		$pick      = array( 'publisher', 'news' );
		$signals[] = 'NewsArticle structured data';
	} elseif ( $has( array( 'HowTo' ) ) ) {
		$pick      = array( 'publisher', 'howto' );
		$signals[] = 'HowTo structured data';
	} elseif ( $has( array( 'ProfilePage' ) ) ) {
		$pick      = array( 'publisher', 'author' );
		$signals[] = 'ProfilePage structured data';
	} elseif ( $has( array( 'TechArticle' ) ) ) {
		$pick      = array( 'saas', 'docs' );
		$signals[] = 'TechArticle structured data';
	} elseif ( $has( array( 'Article', 'BlogPosting', 'Report' ) ) ) {
		$pick      = array( 'publisher', 'article' );
		$signals[] = 'Article structured data';
	} elseif ( $has( array( 'CollectionPage', 'ItemList', 'OfferCatalog' ) ) && $has( array( 'Product', 'Offer', 'OnlineStore', 'Store' ) ) ) {
		$pick      = array( 'ecommerce', 'category' );
		$signals[] = 'Product list structured data';
	}

	// 2. URL path.
	if ( ! $pick ) {
		$rules = array(
			'#/(checkout|basket|cart)\b#'                          => array( 'ecommerce', 'checkout', 'checkout URL' ),
			'#/(delivery|shipping|returns|refunds?)\b#'           => array( 'ecommerce', 'returns', 'delivery or returns URL' ),
			'#/(pricing|plans)\b#'                                 => array( 'saas', 'pricing', 'pricing URL' ),
			'#/(vs|versus|compare|comparison|alternatives?)\b|-vs-#' => array( 'saas', 'comparison', 'comparison URL' ),
			'#/(integrations?|apps|marketplace)/#'                => array( 'saas', 'integration', 'integration URL' ),
			'#/(case-stud(y|ies)|customers?|success-stories)/#'    => array( 'saas', 'case', 'case study URL' ),
			'#/(features?|product)/#'                              => array( 'saas', 'feature', 'feature URL' ),
			'#/(solutions?|use-cases?)/#'                          => array( 'saas', 'solution', 'solution URL' ),
			'#/(for|industries|teams?)/#'                          => array( 'saas', 'audience', 'audience URL' ),
			'#/(docs|help|support|kb|knowledge-base|documentation)/#' => array( 'saas', 'docs', 'help or docs URL' ),
			'#/(authors?|people|staff|contributors?|profile)/#'    => array( 'publisher', 'author', 'author URL' ),
			'#/(how-to|guides?/how)#'                              => array( 'publisher', 'howto', 'how-to URL' ),
			'#/(best-|reviews?/|top-\d+)#'                         => array( 'publisher', 'roundup', 'review URL' ),
			'#/(news)/#'                                           => array( 'publisher', 'news', 'news URL' ),
			'#/(topics?|tags?|category|section)/#'                 => array( 'publisher', 'hub', 'topic URL' ),
			'#/(blog|articles?|insights|guides?)/#'                => array( 'publisher', 'article', 'article URL' ),
			'#/(brands?)/#'                                        => array( 'ecommerce', 'brand', 'brand URL' ),
			'#/(products?|p|item|shop)/#'                          => array( 'ecommerce', 'product', 'product URL' ),
			'#/(collections?|c|categories)/#'                      => array( 'ecommerce', 'category', 'category URL' ),
		);
		foreach ( $rules as $re => $r ) {
			if ( preg_match( $re, $path ) ) {
				$pick      = array( $r[0], $r[1] );
				$signals[] = ucfirst( $r[2] ) . ' (' . Tf_Assess_Context::cut( $path, 50 ) . ')';
				break;
			}
		}
	}

	// 3. Home page and og:type.
	if ( ! $pick && ( '' === trim( $path, '/' ) ) ) {
		$sector = 'publisher';
		if ( $has( array( 'OnlineStore', 'Store', 'Product', 'Offer' ) ) ) {
			$sector = 'ecommerce';
		} elseif ( $has( Tf_Assess_Schema_Check::software_types() ) ) {
			$sector = 'saas';
		} elseif ( preg_match( '/\b(add to (cart|basket)|free delivery|checkout)\b/i', $ctx->text() ) ) {
			$sector = 'ecommerce';
		} elseif ( preg_match( '/\b(free trial|sign up|book a demo|pricing)\b/i', $ctx->text() ) ) {
			$sector = 'saas';
		}
		$pick      = array( $sector, 'home' );
		$signals[] = 'Home page URL';
	}
	if ( ! $pick ) {
		$og = strtolower( (string) $ctx->meta( 'og:type' ) );
		if ( 'product' === $og || 'og:product' === $og ) {
			$pick = array( 'ecommerce', 'product' );
		} elseif ( 'article' === $og ) {
			$pick = array( 'publisher', 'article' );
		} elseif ( 'profile' === $og ) {
			$pick = array( 'publisher', 'author' );
		}
		if ( $pick ) {
			$signals[] = 'og:type "' . $og . '"';
		}
	}
	if ( ! $pick ) {
		$pick      = array( 'publisher', 'article' );
		$signals[] = 'No clear signal: please choose the page type';
	}
	if ( $types ) {
		$signals[] = 'Types found: ' . Tf_Assess_Context::cut( implode( ', ', $types ), 80 );
	}
	return array( 'sector' => $pick[0], 'page_type' => $pick[1], 'signals' => $signals );
}
