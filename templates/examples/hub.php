<?php
/**
 * /examples/ — Optimised Page Examples hub.
 *
 * @package ThinkFurther
 */

get_header();
$tf_hub     = tf_ex_hub();
$tf_stats   = tf_ex_stats();
$tf_sectors = tf_ex_sectors();
$tf_helps   = $tf_hub['helps'];
?>
<section class="page-hero theme-dark exm-hero">
	<div class="page-hero__grid" aria-hidden="true"></div>
	<div class="container">
		<?php get_template_part( 'template-parts/breadcrumbs' ); ?>
		<?php tf_eyebrow( $tf_hub['hero']['eyebrow'] ); ?>
		<h1 class="page-hero__title"><?php echo esc_html( $tf_hub['hero']['h1'] ); ?></h1>
		<p class="page-hero__subline"><?php echo esc_html( $tf_hub['hero']['intro'] ); ?></p>
		<dl class="exm-stats">
			<div><dt><?php esc_html_e( 'Site types', 'thinkfurther' ); ?></dt><dd><?php echo esc_html( $tf_stats['sectors'] ); ?></dd></div>
			<div><dt><?php esc_html_e( 'Annotated pages', 'thinkfurther' ); ?></dt><dd><?php echo esc_html( $tf_stats['pages'] ); ?></dd></div>
			<div><dt><?php esc_html_e( 'Labelled elements', 'thinkfurther' ); ?></dt><dd><?php echo esc_html( $tf_stats['labels'] ); ?></dd></div>
		</dl>
		<div class="exm-hero__actions">
			<a class="btn btn--volt btn--lg" href="<?php echo esc_url( tf_ex_url( $tf_sectors[0]['id'], $tf_sectors[0]['pages'][0]['slug'] ) . '#tour' ); ?>"><?php esc_html_e( 'Take the guided tour', 'thinkfurther' ); ?> <span aria-hidden="true">&rarr;</span></a>
			<a class="arrow-link arrow-link--light" href="<?php echo esc_url( tf_ex_assess_url() ); ?>"><span class="arrow-link__label"><?php esc_html_e( 'Assess your own URL', 'thinkfurther' ); ?></span><span class="arrow-link__arrow" aria-hidden="true">&rarr;</span></a>
		</div>
		<?php tf_ex_attribution(); ?>
	</div>
</section>

<section class="section section--tight exm-picker" aria-labelledby="exm-picker-title" data-exm-picker>
	<div class="container">
		<h2 id="exm-picker-title" class="screen-reader-text"><?php esc_html_e( 'Find an example', 'thinkfurther' ); ?></h2>
		<div class="exm-picker__grid">
			<fieldset class="exm-picker__step">
				<legend><span class="exm-step-num" aria-hidden="true">1</span> <?php esc_html_e( 'What kind of site are you exploring?', 'thinkfurther' ); ?></legend>
				<div class="exm-picker__options">
					<?php foreach ( $tf_sectors as $tf_i => $tf_s ) : ?>
						<label class="exm-option">
							<input type="radio" name="exm-sector" value="<?php echo esc_attr( $tf_s['id'] ); ?>" <?php checked( 0, $tf_i ); ?>>
							<span class="exm-option__name"><?php echo esc_html( $tf_s['name'] ); ?></span>
							<span class="exm-option__meta"><?php echo esc_html( $tf_s['brand'] ); ?></span>
						</label>
					<?php endforeach; ?>
				</div>
			</fieldset>
			<div class="exm-picker__step">
				<p class="exm-picker__legend"><span class="exm-step-num" aria-hidden="true">2</span> <?php esc_html_e( 'Pick a page', 'thinkfurther' ); ?></p>
				<?php foreach ( $tf_sectors as $tf_s ) : ?>
					<ul class="exm-chips-nav" data-sector="<?php echo esc_attr( $tf_s['id'] ); ?>" aria-label="<?php echo esc_attr( sprintf( /* translators: %s sector */ __( '%s pages', 'thinkfurther' ), $tf_s['name'] ) ); ?>">
						<?php foreach ( $tf_s['pages'] as $tf_p ) : ?>
							<li><a href="<?php echo esc_url( tf_ex_url( $tf_s['id'], $tf_p['slug'] ) ); ?>"><?php echo esc_html( $tf_p['title'] ); ?> <span class="exm-count"><?php echo esc_html( $tf_p['labels'] ); ?></span></a></li>
						<?php endforeach; ?>
					</ul>
				<?php endforeach; ?>
			</div>
		</div>
	</div>
</section>

<section class="section exm-find" aria-labelledby="exm-find-title">
	<div class="container">
		<div class="section-head">
			<?php tf_eyebrow( __( 'Inside the library', 'thinkfurther' ) ); ?>
			<h2 id="exm-find-title" class="section-head__title"><?php esc_html_e( 'What you\'ll find here', 'thinkfurther' ); ?></h2>
			<p class="exm-lede"><?php echo esc_html( $tf_hub['what_youll_find']['intro'] ); ?></p>
		</div>
		<div class="exm-find__grid">
			<?php foreach ( $tf_hub['what_youll_find']['cards'] as $tf_i => $tf_c ) : ?>
				<div class="exm-find__card">
					<span class="exm-find__num" aria-hidden="true"><?php echo esc_html( str_pad( (string) ( $tf_i + 1 ), 2, '0', STR_PAD_LEFT ) ); ?></span>
					<h3><?php echo esc_html( $tf_c['title'] ); ?></h3>
					<p><?php echo esc_html( $tf_c['body'] ); ?></p>
				</div>
			<?php endforeach; ?>
		</div>
	</div>
</section>

<section class="section exm-sectors" id="sectors" aria-labelledby="exm-sectors-title">
	<div class="container">
		<div class="section-head">
			<?php tf_eyebrow( __( 'Three fictional sites', 'thinkfurther' ) ); ?>
			<h2 id="exm-sectors-title" class="section-head__title"><?php esc_html_e( 'Choose a sector and page type', 'thinkfurther' ); ?></h2>
			<p class="exm-lede"><?php echo esc_html( $tf_hub['sectors_intro'] ); ?></p>
		</div>
		<div class="exm-sectors__grid">
			<?php foreach ( $tf_sectors as $tf_s ) : ?>
				<?php $tf_total = array_sum( wp_list_pluck( $tf_s['pages'], 'labels' ) ); ?>
				<article class="exm-sector" id="sector-<?php echo esc_attr( $tf_s['id'] ); ?>">
					<header class="exm-sector__head">
						<h3><a href="<?php echo esc_url( tf_ex_url( $tf_s['id'] ) ); ?>"><?php echo esc_html( $tf_s['name'] ); ?></a></h3>
						<p><strong><?php echo esc_html( $tf_s['brand'] ); ?></strong>: <?php echo esc_html( $tf_s['what'] ); ?></p>
						<p class="exm-sector__meta"><?php echo esc_html( sprintf( /* translators: 1: page types, 2: labels */ __( '%1$d page types · %2$d labels', 'thinkfurther' ), count( $tf_s['pages'] ), $tf_total ) ); ?></p>
					</header>
					<ul class="exm-sector__pages">
						<?php foreach ( $tf_s['pages'] as $tf_p ) : ?>
							<li>
								<a href="<?php echo esc_url( tf_ex_url( $tf_s['id'], $tf_p['slug'] ) ); ?>">
									<?php echo tf_ex_wireframe( $tf_p['page_type'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
									<span class="exm-sector__ptitle"><?php echo esc_html( $tf_p['title'] ); ?></span>
									<span class="exm-count"><?php echo esc_html( sprintf( /* translators: %d labels */ _n( '%d label', '%d labels', $tf_p['labels'], 'thinkfurther' ), $tf_p['labels'] ) ); ?></span>
								</a>
							</li>
						<?php endforeach; ?>
					</ul>
					<a class="btn btn--solid exm-sector__start" href="<?php echo esc_url( tf_ex_url( $tf_s['id'], $tf_s['pages'][0]['slug'] ) ); ?>">
						<?php echo esc_html( sprintf( /* translators: %s sector */ __( 'Start with %s', 'thinkfurther' ), $tf_s['name'] ) ); ?> <span aria-hidden="true">&rarr;</span>
					</a>
				</article>
			<?php endforeach; ?>
		</div>
		<p class="exm-muted exm-suggest"><?php printf( wp_kses( /* translators: %s contact URL */ __( 'Missing a sector or page type? <a href="%s">Suggest one</a>.', 'thinkfurther' ), array( 'a' => array( 'href' => array() ) ) ), esc_url( home_url( '/contact/' ) ) ); ?></p>
	</div>
</section>

<section class="section exm-compare theme-dark" id="seo-vs-ai" aria-labelledby="exm-compare-title">
	<div class="container">
		<div class="section-head">
			<?php tf_eyebrow( __( 'SEO | AI search', 'thinkfurther' ) ); ?>
			<h2 id="exm-compare-title" class="section-head__title"><?php echo esc_html( $tf_hub['comparison']['title'] ); ?></h2>
		</div>
		<div class="exm-compare__intro">
			<?php foreach ( $tf_hub['comparison']['intro'] as $tf_p ) : ?>
				<p><?php echo esc_html( $tf_p ); ?></p>
			<?php endforeach; ?>
		</div>
		<div class="exm-split" role="list">
			<div class="exm-split__head" aria-hidden="true"><span></span><span><?php esc_html_e( 'SEO', 'thinkfurther' ); ?></span><span><?php esc_html_e( 'AI search', 'thinkfurther' ); ?></span></div>
			<?php foreach ( $tf_hub['comparison']['rows'] as $tf_r ) : ?>
				<div class="exm-split__row" role="listitem">
					<h3 class="exm-split__area"><?php echo esc_html( $tf_r['area'] ); ?></h3>
					<div class="exm-split__col exm-split__col--seo"><span class="exm-split__label"><?php esc_html_e( 'SEO', 'thinkfurther' ); ?></span><p><?php echo esc_html( $tf_r['seo'] ); ?></p></div>
					<div class="exm-split__col exm-split__col--ai"><span class="exm-split__label"><?php esc_html_e( 'AI search', 'thinkfurther' ); ?></span><p><?php echo esc_html( $tf_r['ai_search'] ); ?></p></div>
					<div class="exm-split__src"><span class="screen-reader-text"><?php esc_html_e( 'Sources:', 'thinkfurther' ); ?></span><?php echo tf_ex_link_list( $tf_r['sources'], 'exm-chips exm-chips--dark' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></div>
				</div>
			<?php endforeach; ?>
		</div>
		<p class="exm-compare__note"><?php echo esc_html( $tf_hub['comparison']['note'] ); ?></p>
	</div>
</section>

<section class="section exm-howto" aria-labelledby="exm-howto-title">
	<div class="container">
		<div class="section-head">
			<?php tf_eyebrow( __( 'Four steps', 'thinkfurther' ) ); ?>
			<h2 id="exm-howto-title" class="section-head__title"><?php esc_html_e( 'How to use the examples', 'thinkfurther' ); ?></h2>
		</div>
		<ol class="exm-steps">
			<?php foreach ( $tf_hub['how_to_use'] as $tf_step ) : ?>
				<li><h3><?php echo esc_html( $tf_step['title'] ); ?></h3><p><?php echo esc_html( $tf_step['body'] ); ?></p></li>
			<?php endforeach; ?>
		</ol>

		<div class="exm-legend" id="badges">
			<div class="exm-legend__col">
				<h3><?php esc_html_e( 'Who each recommendation helps', 'thinkfurther' ); ?></h3>
				<ul class="exm-legend__list">
					<?php foreach ( $tf_helps as $tf_h ) : ?>
						<li><span class="exm-help exm-help--<?php echo esc_attr( sanitize_title( $tf_h['id'] ) ); ?>"><?php echo esc_html( $tf_h['id'] ); ?></span> <?php echo esc_html( $tf_h['text'] ); ?></li>
					<?php endforeach; ?>
				</ul>
				<p class="exm-muted"><?php echo esc_html( $tf_hub['helps_note'] ); ?></p>
			</div>
			<div class="exm-legend__col">
				<h3><?php esc_html_e( 'What each badge means', 'thinkfurther' ); ?></h3>
				<ul class="exm-legend__list">
					<?php foreach ( $tf_hub['badges'] as $tf_b ) : ?>
						<li><?php echo tf_ex_badge( $tf_b['id'], false ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?> <?php echo esc_html( $tf_b['description'] ); ?></li>
					<?php endforeach; ?>
				</ul>
			</div>
		</div>
		<?php tf_ex_disclaimer(); ?>
	</div>
</section>

<section id="faqs" class="section faq-section exm-faqs" aria-labelledby="exm-faq-title">
	<div class="container">
		<div class="split">
			<div class="split__lead">
				<?php tf_eyebrow( __( 'FAQ', 'thinkfurther' ) ); ?>
				<h2 id="exm-faq-title" class="section-head__title"><?php esc_html_e( 'Frequently asked questions', 'thinkfurther' ); ?></h2>
				<?php tf_ex_attribution(); ?>
			</div>
			<div class="split__body">
				<div class="faq-list">
					<?php foreach ( $tf_hub['faqs'] as $tf_f ) : ?>
						<details class="faq">
							<summary class="faq__q"><span><?php echo esc_html( $tf_f['q'] ); ?></span><span class="faq__icon" aria-hidden="true"></span></summary>
							<div class="faq__a"><p><?php echo tf_ex_faq_html( $tf_f['a_html'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></p></div>
						</details>
					<?php endforeach; ?>
				</div>
			</div>
		</div>
	</div>
</section>

<?php
get_template_part( 'template-parts/cta' );
get_footer();
