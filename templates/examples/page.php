<?php
/**
 * /examples/{sector}/{page}/ — annotated example page ("inspector" layout).
 *
 * Without JavaScript: the mock page with numbered links, followed by every
 * recommendation in full. With JavaScript: an inspector panel (tabs), a
 * guided tour and a "Show all recommendations" toggle.
 *
 * @package ThinkFurther
 */

get_header();
$tf_ctx    = tf_ex_context();
$tf_sector = $tf_ctx['sector'];
$tf_page   = $tf_ctx['page'];
$tf_short  = array();
foreach ( $tf_page['labels'] as $tf_l ) {
	$tf_short[ (int) $tf_l['number'] ] = $tf_l['short'];
}
$tf_blocks = $tf_page['mock']['blocks'];
$tf_count  = count( $tf_page['labels'] );
?>
<section class="exm-pagehead">
	<div class="container">
		<?php get_template_part( 'template-parts/breadcrumbs' ); ?>
		<div class="exm-pagehead__row">
			<div>
				<p class="exm-fictional"><span aria-hidden="true">&#9888;</span> <?php echo esc_html( sprintf( /* translators: 1: sector, 2: brand */ __( 'Fictional example · %1$s · %2$s', 'thinkfurther' ), $tf_sector['name'], $tf_page['brand']['name'] ) ); ?></p>
				<h1 class="exm-pagehead__title"><?php echo esc_html( sprintf( /* translators: %s page type */ __( '%s example', 'thinkfurther' ), $tf_page['title'] ) ); ?></h1>
				<p class="exm-pagehead__summary"><?php echo esc_html( $tf_page['summary'] ); ?></p>
			</div>
			<div class="exm-toolbar" data-exm-toolbar hidden>
				<button type="button" class="btn btn--solid" data-exm-tour-start><?php esc_html_e( 'Start the tour', 'thinkfurther' ); ?></button>
				<button type="button" class="btn btn--ghost" data-exm-showall aria-pressed="false" aria-controls="exm-recs"><?php esc_html_e( 'Show all recommendations', 'thinkfurther' ); ?></button>
			</div>
		</div>
	</div>
</section>

<?php tf_ex_sector_nav( $tf_sector['id'] ); ?>

<nav class="exm-pagechips container" aria-label="<?php echo esc_attr( sprintf( /* translators: %s sector */ __( '%s page types', 'thinkfurther' ), $tf_sector['name'] ) ); ?>">
	<ul>
		<?php foreach ( $tf_sector['pages'] as $tf_p ) : ?>
			<li><a href="<?php echo esc_url( tf_ex_url( $tf_sector['id'], $tf_p['slug'] ) ); ?>"<?php echo $tf_p['slug'] === $tf_page['slug'] ? ' aria-current="page"' : ''; ?>><?php echo esc_html( $tf_p['title'] ); ?> <span class="exm-count"><?php echo esc_html( $tf_p['labels'] ); ?></span></a></li>
		<?php endforeach; ?>
	</ul>
</nav>

<div class="exm-workspace container" data-exm-workspace data-count="<?php echo esc_attr( $tf_count ); ?>">
	<div class="exm-canvas">
		<figure class="exm-browser" aria-label="<?php echo esc_attr( sprintf( /* translators: %s brand */ __( 'Mock page for the fictional brand %s, with numbered markers', 'thinkfurther' ), $tf_page['brand']['name'] ) ); ?>">
			<?php foreach ( $tf_blocks as $tf_b ) : ?>
				<?php if ( 'url-bar' === $tf_b['type'] ) : ?>
					<div class="exm-browser__bar" data-block="url-bar">
						<span class="exm-browser__dots" aria-hidden="true"><i></i><i></i><i></i></span>
						<span class="exm-browser__url">
							<?php foreach ( $tf_b['pins'] as $tf_n ) : ?>
								<?php echo tf_ex_marker( $tf_n, $tf_short[ $tf_n ] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
							<?php endforeach; ?>
							<span class="exm-browser__urltext"><?php echo esc_html( $tf_b['url'] ); ?></span>
						</span>
					</div>
					<div class="exm-browser__page xm-root">
				<?php elseif ( 'page-wide' === $tf_b['type'] ) : ?>
					<div class="exm-pagewide" data-block="page-wide">
						<span class="exm-pagewide__label"><?php esc_html_e( 'Page-wide', 'thinkfurther' ); ?></span>
						<?php foreach ( $tf_b['pins'] as $tf_n ) : ?>
							<span class="exm-pagewide__item"><?php echo tf_ex_marker( $tf_n, $tf_short[ $tf_n ] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span><?php echo esc_html( $tf_short[ $tf_n ] ); ?></span></span>
						<?php endforeach; ?>
					</div>
				<?php else : ?>
					<div class="exm-block" data-block="<?php echo esc_attr( $tf_b['id'] ); ?>">
						<?php echo tf_ex_mock_html( $tf_b['html'], $tf_short ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- theme-shipped, sanitised at import and validated. ?>
					</div>
				<?php endif; ?>
			<?php endforeach; ?>
					</div>
			<figcaption class="exm-browser__caption"><?php echo esc_html( tf_ex_hub()['disclaimer']['fictional'] ); ?></figcaption>
		</figure>
	</div>

	<aside class="exm-inspector" data-exm-inspector aria-label="<?php esc_attr_e( 'Inspector', 'thinkfurther' ); ?>" hidden>
		<div class="exm-inspector__inner">
			<div class="exm-inspector__empty" data-exm-empty>
				<p class="exm-inspector__kicker"><?php esc_html_e( 'Inspector', 'thinkfurther' ); ?></p>
				<p class="exm-inspector__lead"><?php echo esc_html( sprintf( /* translators: %d labels */ __( 'Select any of the %d numbered markers on the page, or start the tour.', 'thinkfurther' ), $tf_count ) ); ?></p>
				<ol class="exm-inspector__index">
					<?php foreach ( $tf_page['labels'] as $tf_l ) : ?>
						<li><a href="#label-<?php echo esc_attr( $tf_l['number'] ); ?>" data-n="<?php echo esc_attr( $tf_l['number'] ); ?>"><span class="exm-inspector__n"><?php echo esc_html( $tf_l['number'] ); ?></span><?php echo esc_html( $tf_l['element'] ); ?></a></li>
					<?php endforeach; ?>
				</ol>
			</div>
			<div class="exm-inspector__active" data-exm-active hidden></div>
		</div>
	</aside>
</div>

<div class="exm-tourbar" data-exm-tourbar hidden role="region" aria-label="<?php esc_attr_e( 'Guided tour', 'thinkfurther' ); ?>">
	<div class="exm-tourbar__inner container">
		<div class="exm-tourbar__progress"><span class="exm-tourbar__fill" data-exm-fill></span></div>
		<p class="exm-tourbar__status" data-exm-status aria-live="polite"></p>
		<div class="exm-tourbar__btns">
			<button type="button" class="btn btn--ghost" data-exm-prev><?php esc_html_e( 'Back', 'thinkfurther' ); ?></button>
			<button type="button" class="btn btn--solid" data-exm-next><?php esc_html_e( 'Next', 'thinkfurther' ); ?></button>
			<button type="button" class="btn btn--ghost" data-exm-exit><?php esc_html_e( 'Exit tour', 'thinkfurther' ); ?></button>
		</div>
		<p class="exm-tourbar__keys"><?php esc_html_e( 'Use the arrow keys to move, Esc to exit.', 'thinkfurther' ); ?></p>
	</div>
</div>

<section class="section exm-recs" id="exm-recs" aria-labelledby="exm-recs-title" data-exm-recs>
	<div class="container">
		<div class="exm-recs__head">
			<h2 id="exm-recs-title"><?php echo esc_html( sprintf( /* translators: 1: count, 2: page type */ __( 'All %1$d recommendations on this %2$s', 'thinkfurther' ), $tf_count, strtolower( $tf_page['title'] ) ) ); ?></h2>
			<p class="exm-muted"><?php printf( wp_kses( /* translators: %s legend URL */ __( 'Badges show what each recommendation rests on. <a href="%s">See the legend</a>.', 'thinkfurther' ), array( 'a' => array( 'href' => array() ) ) ), esc_url( tf_ex_url() . '#badges' ) ); ?></p>
		</div>
		<div class="exm-recs__list">
			<?php
			foreach ( $tf_page['labels'] as $tf_l ) {
				tf_ex_render_label( $tf_l );
			}
			?>
		</div>
	</div>
</section>

<section class="section section--tight" aria-label="<?php esc_attr_e( 'More examples', 'thinkfurther' ); ?>">
	<div class="container">
		<?php tf_ex_pager( $tf_page['key'] ); ?>
		<?php tf_ex_disclaimer(); ?>
		<?php tf_ex_attribution(); ?>
		<p class="exm-assess-cta"><a class="arrow-link" href="<?php echo esc_url( tf_ex_assess_url() ); ?>"><span class="arrow-link__label"><?php echo esc_html( sprintf( /* translators: %s page type */ __( 'Check your own %s against these recommendations', 'thinkfurther' ), strtolower( $tf_page['title'] ) ) ); ?></span><span class="arrow-link__arrow" aria-hidden="true">&rarr;</span></a></p>
	</div>
</section>

<?php
get_template_part( 'template-parts/cta' );
get_footer();
