<?php
/**
 * Optimised Page Examples — rendering helpers.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Inline SVG shape for a badge (shape + colour + text: never colour alone).
 *
 * @param string $shape square|circle|diamond|shield|triangle|half.
 * @return string
 */
function tf_ex_badge_shape_svg( $shape ) {
	$shapes = array(
		'square'   => '<rect x="2" y="2" width="10" height="10"/>',
		'circle'   => '<circle cx="7" cy="7" r="5.5"/>',
		'diamond'  => '<path d="M7 1 13 7 7 13 1 7z"/>',
		'shield'   => '<path d="M7 1 12.5 3v4c0 3-2.4 5.2-5.5 6-3.1-.8-5.5-3-5.5-6V3z"/>',
		'triangle' => '<path d="M7 1.5 13 12.5H1z"/>',
		'half'     => '<circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 1.5a5.5 5.5 0 0 1 0 11z"/>',
	);
	$inner = isset( $shapes[ $shape ] ) ? $shapes[ $shape ] : $shapes['square'];
	return '<svg class="exm-badge__shape" viewBox="0 0 14 14" width="12" height="12" aria-hidden="true" focusable="false" fill="currentColor">' . $inner . '</svg>';
}

/**
 * Badge chip.
 *
 * @param string $badge_id Badge id.
 * @param bool   $link     Link to the legend.
 * @return string
 */
function tf_ex_badge( $badge_id, $link = true ) {
	$badges = tf_ex_badges();
	if ( empty( $badges[ $badge_id ] ) ) {
		return '';
	}
	$b    = $badges[ $badge_id ];
	$tag  = $link ? 'a' : 'span';
	$href = $link ? ' href="' . esc_url( tf_ex_url() . '#badges' ) . '" title="' . esc_attr( $b['description'] ) . '"' : '';
	return sprintf(
		'<%1$s class="exm-badge exm-badge--%2$s"%3$s>%4$s<span>%5$s</span></%1$s>',
		$tag,
		esc_attr( $badge_id ),
		$href,
		tf_ex_badge_shape_svg( $b['shape'] ),
		esc_html( $b['label'] )
	);
}

/**
 * Link list (sources / checks).
 *
 * @param array  $links Links [{title,url}].
 * @param string $class List class.
 * @return string
 */
function tf_ex_link_list( $links, $class = 'exm-links' ) {
	if ( empty( $links ) ) {
		return '';
	}
	$out = '<ul class="' . esc_attr( $class ) . '">';
	foreach ( $links as $l ) {
		$out .= '<li><a href="' . esc_url( $l['url'] ) . '" rel="noopener">' . esc_html( $l['title'] ) . '</a></li>';
	}
	return $out . '</ul>';
}

/**
 * Marker (numbered tag) for a label. A real link to the label's article,
 * so it works without JavaScript.
 *
 * @param int    $n     Label number.
 * @param string $short Short label.
 * @return string
 */
function tf_ex_marker( $n, $short ) {
	return sprintf(
		'<a class="exm-marker" href="#label-%1$d" data-n="%1$d" aria-label="%2$s"><span aria-hidden="true">%1$d</span></a>',
		(int) $n,
		/* translators: 1: label number, 2: short label */
		esc_attr( sprintf( __( 'Label %1$d: %2$s', 'thinkfurther' ), $n, $short ) )
	);
}

/**
 * Render a stored mock block's HTML: replace tokens with markers, links and
 * placeholder images. Mock HTML ships with the theme, is sanitised at import
 * (no scripts, event handlers, live JSON-LD or real headings) and is checked
 * again by scripts/validate-examples.php.
 *
 * @param string $html  Stored HTML.
 * @param array  $short Map number → short label.
 * @return string
 */
function tf_ex_mock_html( $html, $short ) {
	$placeholder = TF_THEME_URI . '/assets/img/examples/placeholder.svg';
	$html        = str_replace( '{{ph}}', esc_url( $placeholder ), $html );
	$html        = preg_replace_callback(
		'/\{\{go:([a-z0-9-]+)\}\}/',
		function ( $m ) {
			return esc_url( tf_ex_key_url( $m[1] ) );
		},
		$html
	);
	// A marker placed straight inside a list would make an invalid list: wrap it in a list item.
	$html = preg_replace( '/(<(?:ul|ol)\b[^>]*>)(\s*)(\{\{pin:\d+\}\})/', '$1$2<li class="xm-pinli">$3</li>', $html );
	// Mock controls are drawn as spans: drop button-only attributes and keep the selected state as text.
	$html = preg_replace_callback(
		'/<span\b[^>]*>/',
		function ( $m ) {
			$tag      = $m[0];
			$selected = (bool) preg_match( '/\saria-pressed="true"/', $tag );
			$tag      = preg_replace( '/\s(?:type="button"|aria-(?:pressed|disabled)="[^"]*")/', '', $tag );
			return $selected ? $tag . '<span class="xm-sr">Selected: </span>' : $tag;
		},
		$html
	);
	return preg_replace_callback(
		'/\{\{pin:(\d+)\}\}/',
		function ( $m ) use ( $short ) {
			$n = (int) $m[1];
			return tf_ex_marker( $n, isset( $short[ $n ] ) ? $short[ $n ] : '' );
		},
		$html
	);
}

/**
 * Full label article (server-rendered; the inspector panel reads from it).
 *
 * @param array $l Label.
 * @return void
 */
function tf_ex_render_label( $l ) {
	$n = (int) $l['number'];
	?>
	<article class="exm-label" id="label-<?php echo esc_attr( $n ); ?>" data-n="<?php echo esc_attr( $n ); ?>" data-anchor="<?php echo esc_attr( $l['anchor'] ); ?>" aria-labelledby="label-<?php echo esc_attr( $n ); ?>-t">
		<header class="exm-label__head">
			<span class="exm-label__num" aria-hidden="true"><?php echo esc_html( $n ); ?></span>
			<h3 class="exm-label__title" id="label-<?php echo esc_attr( $n ); ?>-t">
				<span class="screen-reader-text"><?php echo esc_html( sprintf( /* translators: %d label number */ __( 'Label %d:', 'thinkfurther' ), $n ) ); ?> </span><?php echo esc_html( $l['element'] ); ?>
			</h3>
			<div class="exm-label__meta">
				<?php echo tf_ex_badge( $l['badge'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<span class="exm-helps"><span class="screen-reader-text"><?php esc_html_e( 'Helps with:', 'thinkfurther' ); ?> </span>
					<?php foreach ( $l['helps'] as $h ) : ?>
						<span class="exm-help exm-help--<?php echo esc_attr( sanitize_title( $h ) ); ?>"><?php echo esc_html( $h ); ?></span>
					<?php endforeach; ?>
				</span>
			</div>
		</header>

		<div class="exm-label__body">
			<section class="exm-pane" data-pane="why">
				<h4 class="exm-pane__title"><?php esc_html_e( 'Why it matters', 'thinkfurther' ); ?></h4>
				<p><?php echo esc_html( $l['why'] ); ?></p>
				<?php if ( ! empty( $l['legal'] ) ) : ?>
					<p class="exm-legal"><?php echo esc_html( tf_ex_hub()['disclaimer']['legal'] ); ?></p>
				<?php endif; ?>
				<?php if ( ! empty( $l['adapted'] ) ) : ?>
					<p class="exm-adapted"><?php echo esc_html( $l['adapted'] ); ?></p>
				<?php endif; ?>
			</section>

			<section class="exm-pane" data-pane="how">
				<h4 class="exm-pane__title"><?php esc_html_e( 'How to do it', 'thinkfurther' ); ?></h4>
				<p><?php echo esc_html( $l['how'] ); ?></p>
			</section>

			<section class="exm-pane" data-pane="diff">
				<h4 class="exm-pane__title"><?php esc_html_e( 'SEO vs AI search', 'thinkfurther' ); ?></h4>
				<?php if ( ! empty( $l['seo_vs_ai'] ) ) : ?>
					<dl class="exm-diff">
						<div><dt><?php esc_html_e( 'SEO', 'thinkfurther' ); ?></dt><dd><?php echo esc_html( $l['seo_vs_ai']['seo'] ); ?></dd></div>
						<div><dt><?php esc_html_e( 'AI search', 'thinkfurther' ); ?></dt><dd><?php echo esc_html( $l['seo_vs_ai']['ai'] ); ?></dd></div>
					</dl>
				<?php endif; ?>
				<?php if ( ! empty( $l['scope'] ) ) : ?>
					<div class="exm-scope">
						<p class="exm-scope__title"><?php echo esc_html( $l['scope']['title'] ); ?></p>
						<p><?php echo esc_html( $l['scope']['text'] ); ?></p>
						<?php echo tf_ex_link_list( $l['scope']['sources'], 'exm-chips' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					</div>
				<?php endif; ?>
				<?php if ( empty( $l['seo_vs_ai'] ) && empty( $l['scope'] ) ) : ?>
					<p class="exm-muted"><?php esc_html_e( 'No difference noted: this recommendation works the same way for the channels shown above.', 'thinkfurther' ); ?></p>
				<?php endif; ?>
			</section>

			<section class="exm-pane" data-pane="checks">
				<h4 class="exm-pane__title"><?php esc_html_e( 'Checks', 'thinkfurther' ); ?></h4>
				<p class="exm-muted"><?php esc_html_e( 'Verify it with these checks from the original SEOFOMO Checklists:', 'thinkfurther' ); ?></p>
				<?php echo tf_ex_link_list( $l['checks'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<?php if ( ! empty( $l['try_it'] ) ) : ?>
					<div class="exm-try"><p class="exm-try__title"><?php esc_html_e( 'Try it', 'thinkfurther' ); ?></p><p><?php echo esc_html( $l['try_it'] ); ?></p></div>
				<?php endif; ?>
				<?php if ( ! empty( $l['assessable'] ) ) : ?>
					<p class="exm-assessable"><a href="<?php echo esc_url( tf_ex_assess_url() ); ?>"><?php esc_html_e( 'Machine-checkable: test your own URL in the URL Assessor', 'thinkfurther' ); ?></a></p>
				<?php endif; ?>
			</section>

			<section class="exm-pane" data-pane="sources">
				<h4 class="exm-pane__title"><?php esc_html_e( 'Sources', 'thinkfurther' ); ?></h4>
				<?php echo tf_ex_link_list( $l['sources'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<?php if ( ! empty( $l['seo_vs_ai']['sources'] ) ) : ?>
					<p class="exm-muted"><?php esc_html_e( 'SEO vs AI search sources:', 'thinkfurther' ); ?></p>
					<?php echo tf_ex_link_list( $l['seo_vs_ai']['sources'], 'exm-chips' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<?php endif; ?>
				<?php if ( ! empty( $l['evidence'] ) ) : ?>
					<p class="exm-ev__title"><?php esc_html_e( 'What each part rests on', 'thinkfurther' ); ?></p>
					<ul class="exm-ev">
						<?php foreach ( $l['evidence'] as $e ) : ?>
							<li><?php echo tf_ex_badge( $e['badge'], false ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?> <?php echo esc_html( $e['text'] ); ?>
								<?php echo tf_ex_link_list( $e['sources'], 'exm-chips' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></li>
						<?php endforeach; ?>
					</ul>
				<?php endif; ?>
			</section>
		</div>
	</article>
	<?php
}

/**
 * Attribution strip (CC BY 4.0) — on every examples view.
 */
function tf_ex_attribution() {
	$hub = tf_ex_hub();
	$a   = $hub['attribution'];
	?>
	<p class="exm-attribution">
		<?php
		printf(
			/* translators: 1: original link, 2: author link, 3: licence link */
			wp_kses( __( 'Adapted from %1$s by %2$s, licensed %3$s. Changes made: redesigned, rebranded, URL assessor added.', 'thinkfurther' ), array() ),
			'<a href="' . esc_url( $a['source_url'] ) . '">' . esc_html( $a['source_title'] ) . '</a>',
			'<a href="' . esc_url( $a['author_url'] ) . '">' . esc_html( $a['author'] ) . '</a>',
			'<a href="' . esc_url( $a['licence_url'] ) . '" rel="license">CC BY 4.0</a>'
		);
		?>
	</p>
	<?php
}

/**
 * Disclaimer block (fictional data + independence).
 */
function tf_ex_disclaimer() {
	$d = tf_ex_hub()['disclaimer'];
	?>
	<div class="exm-disclaimer">
		<p><?php echo esc_html( $d['fictional'] ); ?></p>
		<p><?php echo esc_html( $d['independence'] ); ?></p>
		<p><?php echo esc_html( $d['dates'] ); ?></p>
	</div>
	<?php
}

/**
 * Sector nav bar (all sectors, current marked).
 *
 * @param string $current Current sector id.
 */
function tf_ex_sector_nav( $current = '' ) {
	?>
	<nav class="exm-sectornav" aria-label="<?php esc_attr_e( 'Example sectors', 'thinkfurther' ); ?>">
		<ul>
			<li><a href="<?php echo esc_url( tf_ex_url() ); ?>"<?php echo '' === $current ? ' aria-current="page"' : ''; ?>><?php esc_html_e( 'All examples', 'thinkfurther' ); ?></a></li>
			<?php foreach ( tf_ex_sectors() as $s ) : ?>
				<li><a href="<?php echo esc_url( tf_ex_url( $s['id'] ) ); ?>"<?php echo $s['id'] === $current ? ' aria-current="true"' : ''; ?>><?php echo esc_html( $s['name'] ); ?> <span class="exm-count"><?php echo esc_html( count( $s['pages'] ) ); ?></span></a></li>
			<?php endforeach; ?>
			<li class="exm-sectornav__assess"><a href="<?php echo esc_url( tf_ex_assess_url() ); ?>"><?php esc_html_e( 'Assess your URL', 'thinkfurther' ); ?></a></li>
		</ul>
	</nav>
	<?php
}

/**
 * Mini wireframe thumbnail for a page type (inline SVG, decorative).
 *
 * @param string $type Page type id.
 * @return string
 */
function tf_ex_wireframe( $type ) {
	$r = function ( $x, $y, $w, $h, $c = 'l' ) {
		return sprintf( '<rect class="wf-%s" x="%d" y="%d" width="%d" height="%d" rx="1.5"/>', $c, $x, $y, $w, $h );
	};
	$parts = $r( 4, 4, 112, 8, 'd' ); // header bar.
	switch ( $type ) {
		case 'product':
			$parts .= $r( 4, 18, 52, 52, 'm' ) . $r( 62, 18, 54, 8, 'd' ) . $r( 62, 30, 30, 6, 'a' ) . $r( 62, 40, 54, 4 ) . $r( 62, 48, 54, 4 ) . $r( 62, 58, 40, 10, 'a' ) . $r( 4, 76, 112, 4 ) . $r( 4, 84, 90, 4 );
			break;
		case 'category':
		case 'facet':
		case 'brand':
			$parts .= $r( 4, 18, 70, 8, 'd' ) . $r( 4, 30, 24, 58 ) . ( 'facet' === $type ? $r( 6, 34, 20, 4, 'a' ) . $r( 6, 42, 20, 4, 'a' ) : '' );
			for ( $i = 0; $i < 6; $i++ ) {
				$parts .= $r( 34 + ( $i % 3 ) * 28, 30 + intdiv( $i, 3 ) * 30, 24, 26, 'm' );
			}
			break;
		case 'checkout':
			$parts .= $r( 4, 18, 112, 6, 'a' ) . $r( 4, 30, 68, 8 ) . $r( 4, 42, 68, 8 ) . $r( 4, 54, 68, 8 ) . $r( 78, 30, 38, 40, 'm' ) . $r( 78, 74, 38, 10, 'a' );
			break;
		case 'pricing':
			for ( $i = 0; $i < 3; $i++ ) {
				$parts .= $r( 4 + $i * 38, 22, 34, 50, 1 === $i ? 'a' : 'm' );
			}
			$parts .= $r( 4, 78, 112, 4 ) . $r( 4, 85, 112, 4 );
			break;
		case 'comparison':
			$parts .= $r( 4, 18, 80, 8, 'd' ) . $r( 4, 32, 54, 56, 'm' ) . $r( 62, 32, 54, 56, 'm' ) . $r( 26, 52, 10, 10, 'a' );
			break;
		case 'home':
			$parts .= $r( 4, 18, 112, 30, 'm' ) . $r( 12, 26, 60, 6, 'd' ) . $r( 12, 36, 30, 6, 'a' );
			for ( $i = 0; $i < 3; $i++ ) {
				$parts .= $r( 4 + $i * 38, 54, 34, 34 );
			}
			break;
		case 'author':
			$parts .= '<circle class="wf-m" cx="22" cy="34" r="14"/>' . $r( 42, 24, 60, 8, 'd' ) . $r( 42, 36, 74, 4 ) . $r( 4, 56, 112, 4 ) . $r( 4, 64, 112, 4 ) . $r( 4, 72, 80, 4 );
			break;
		case 'hub':
		case 'roundup':
			$parts .= $r( 4, 18, 80, 8, 'd' );
			for ( $i = 0; $i < 4; $i++ ) {
				$parts .= $r( 4 + ( $i % 2 ) * 57, 30 + intdiv( $i, 2 ) * 30, 55, 26, 'm' );
			}
			break;
		default: // article, news, howto, guide, docs, feature, solution, audience, integration, case, returns.
			$parts .= $r( 4, 18, 90, 8, 'd' ) . $r( 4, 30, 50, 4, 'a' ) . $r( 4, 40, 112, 4 ) . $r( 4, 48, 112, 4 ) . $r( 4, 56, 100, 4 ) . $r( 4, 66, 112, 20, 'm' );
	}
	return '<svg class="exm-wf" viewBox="0 0 120 92" aria-hidden="true" focusable="false">' . $parts . '</svg>';
}

/**
 * Previous / Next paging across all 24 example pages.
 *
 * @param string $key Current page key.
 */
function tf_ex_pager( $key ) {
	$order = tf_ex_order();
	$keys  = wp_list_pluck( $order, 'key' );
	$i     = array_search( $key, $keys, true );
	if ( false === $i ) {
		return;
	}
	$prev = $i > 0 ? $order[ $i - 1 ] : null;
	$next = $i < count( $order ) - 1 ? $order[ $i + 1 ] : null;
	?>
	<nav class="exm-pager" aria-label="<?php esc_attr_e( 'Example pages', 'thinkfurther' ); ?>">
		<?php if ( $prev ) : ?>
			<a class="exm-pager__prev" href="<?php echo esc_url( tf_ex_url( $prev['sector'], $prev['slug'] ) ); ?>" rel="prev"><span class="exm-pager__dir"><?php esc_html_e( 'Previous', 'thinkfurther' ); ?></span><span><?php echo esc_html( $prev['sector_name'] . ' · ' . $prev['title'] ); ?></span></a>
		<?php else : ?>
			<span></span>
		<?php endif; ?>
		<span class="exm-pager__pos"><?php echo esc_html( sprintf( /* translators: 1: position 2: total */ __( 'Page %1$d of %2$d', 'thinkfurther' ), $i + 1, count( $order ) ) ); ?></span>
		<?php if ( $next ) : ?>
			<a class="exm-pager__next" href="<?php echo esc_url( tf_ex_url( $next['sector'], $next['slug'] ) ); ?>" rel="next"><span class="exm-pager__dir"><?php esc_html_e( 'Next', 'thinkfurther' ); ?></span><span><?php echo esc_html( $next['sector_name'] . ' · ' . $next['title'] ); ?></span></a>
		<?php endif; ?>
	</nav>
	<?php
}

/**
 * Replace hub FAQ link placeholders with live URLs.
 *
 * @param string $html Answer HTML.
 * @return string
 */
function tf_ex_faq_html( $html ) {
	$blog = get_option( 'page_for_posts' );
	$map  = array(
		'{{assess}}'   => esc_url( tf_ex_assess_url() ),
		'{{contact}}'  => esc_url( home_url( '/contact/' ) ),
		'{{insights}}' => esc_url( $blog ? get_permalink( $blog ) : home_url( '/blog/' ) ),
		'{{cta}}'      => esc_url( tf_cta_url() ),
	);
	return wp_kses(
		strtr( $html, $map ),
		array(
			'a'      => array( 'href' => array(), 'rel' => array() ),
			'b'      => array(),
			'strong' => array(),
			'em'     => array(),
			'code'   => array(),
		)
	);
}
