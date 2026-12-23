<?php
/**
 * /examples/assess/ — URL Assessor.
 *
 * The form and the scoring method are server-rendered. assets/js/assessor.js
 * calls the REST endpoints and builds the results with textContent only.
 *
 * @package ThinkFurther
 */

get_header();
$tf_badges  = tf_ex_badges();
$tf_weights = Tf_Assess_Registry::weights();
$tf_sectors = tf_ex_sectors();
?>
<section class="page-hero theme-dark exm-hero exm-hero--compact">
	<div class="page-hero__grid" aria-hidden="true"></div>
	<div class="container">
		<?php get_template_part( 'template-parts/breadcrumbs' ); ?>
		<?php tf_eyebrow( __( 'Free tool', 'thinkfurther' ) ); ?>
		<h1 class="page-hero__title"><?php esc_html_e( 'URL Assessor', 'thinkfurther' ); ?></h1>
		<p class="page-hero__subline"><?php esc_html_e( 'Check one of your pages against the recommendations for its page type. We fetch the page once, run the checks we can verify from its HTML, robots.txt and sitemap, and list the rest as manual checks with the steps to follow.', 'thinkfurther' ); ?></p>
	</div>
</section>

<section class="section exm-assess" aria-label="<?php esc_attr_e( 'Check a page', 'thinkfurther' ); ?>">
	<div class="container">
		<form class="exm-assess__form" id="exm-assess-form" novalidate>
			<div class="exm-assess__error" role="alert" aria-live="assertive" data-assess-error></div>

			<div class="exm-assess__row">
				<div class="avc-field exm-assess__url">
					<label for="exm-assess-url"><?php esc_html_e( 'Page URL', 'thinkfurther' ); ?></label>
					<input id="exm-assess-url" name="url" type="url" inputmode="url" autocomplete="url" required placeholder="https://www.example.com/product/blue-hoodie/" aria-describedby="exm-assess-url-hint" />
					<span class="avc-hint" id="exm-assess-url-hint"><?php esc_html_e( 'A public page on your own site. We suggest a page type once we\'ve looked at it.', 'thinkfurther' ); ?></span>
				</div>
				<div class="avc-field">
					<label for="exm-assess-type"><?php esc_html_e( 'Page type', 'thinkfurther' ); ?></label>
					<select id="exm-assess-type" name="type" required aria-describedby="exm-assess-type-hint">
						<option value=""><?php esc_html_e( 'Choose a page type', 'thinkfurther' ); ?></option>
						<?php foreach ( $tf_sectors as $tf_s ) : ?>
							<optgroup label="<?php echo esc_attr( $tf_s['name'] ); ?>">
								<?php foreach ( $tf_s['pages'] as $tf_p ) : ?>
									<option value="<?php echo esc_attr( $tf_s['id'] . ':' . $tf_p['page_type'] ); ?>"><?php echo esc_html( $tf_s['name'] . ': ' . $tf_p['title'] . ' (' . $tf_p['labels'] . ')' ); ?></option>
								<?php endforeach; ?>
							</optgroup>
						<?php endforeach; ?>
					</select>
					<span class="avc-hint" id="exm-assess-type-hint" data-assess-suggest aria-live="polite"><?php esc_html_e( 'The number is how many recommendations we check against.', 'thinkfurther' ); ?></span>
				</div>
			</div>

			<div class="avc-hp" aria-hidden="true">
				<label for="exm-assess-website"><?php esc_html_e( 'Leave this empty', 'thinkfurther' ); ?></label>
				<input id="exm-assess-website" name="website" type="text" tabindex="-1" autocomplete="off" />
			</div>

			<div class="avc-form__actions">
				<button type="button" class="btn btn--ghost" data-assess-detect><?php esc_html_e( 'Suggest page type', 'thinkfurther' ); ?></button>
				<button type="submit" class="btn btn--solid" data-assess-run><?php esc_html_e( 'Check this page', 'thinkfurther' ); ?> <span aria-hidden="true">&rarr;</span></button>
				<p class="avc-form__note"><?php esc_html_e( 'Up to 10 checks an hour. Results are kept for 24 hours, then deleted. We don\'t store your page.', 'thinkfurther' ); ?></p>
			</div>
			<noscript><p class="exm-assess__noscript"><?php esc_html_e( 'The assessor needs JavaScript. You can still use the annotated examples to check a page by hand.', 'thinkfurther' ); ?></p></noscript>
		</form>

		<div class="exm-assess__progress" data-assess-progress hidden>
			<div class="avc-loading__ring" aria-hidden="true"></div>
			<p class="avc-loading__title" role="status" aria-live="polite" data-assess-status><?php esc_html_e( 'Fetching your page…', 'thinkfurther' ); ?></p>
			<p class="avc-loading__step"><?php esc_html_e( 'Reading the HTML, robots.txt, llms.txt and your sitemap. This usually takes 5 to 20 seconds.', 'thinkfurther' ); ?></p>
		</div>

		<div class="exm-report" data-assess-report hidden tabindex="-1" aria-labelledby="exm-report-title">
			<header class="exm-report__head">
				<div class="avc-ring" aria-hidden="true">
					<svg viewBox="0 0 120 120"><circle class="avc-ring__track" cx="60" cy="60" r="52"/><circle class="avc-ring__fill" cx="60" cy="60" r="52" stroke-dasharray="326.7" stroke-dashoffset="326.7" data-r="ring"/></svg>
					<div class="avc-ring__num"><span class="avc-ring__score" data-r="score">–</span><span class="avc-ring__of">/100</span></div>
				</div>
				<div>
					<p class="avc-eyebrow" data-r="kind"></p>
					<h2 class="exm-report__title" id="exm-report-title"><?php esc_html_e( 'Your results', 'thinkfurther' ); ?> <span class="screen-reader-text" data-r="score-sr"></span></h2>
					<p class="exm-report__url"><a data-r="url" href="#results" rel="nofollow noopener" target="_blank"></a></p>
					<ul class="exm-report__counts" data-r="counts"></ul>
					<p class="exm-report__meta" data-r="meta"></p>
				</div>
			</header>

			<div class="exm-report__actions">
				<button type="button" class="btn btn--ghost" data-assess-copy><?php esc_html_e( 'Copy summary', 'thinkfurther' ); ?></button>
				<button type="button" class="btn btn--ghost" data-assess-print><?php esc_html_e( 'Download report (PDF)', 'thinkfurther' ); ?></button>
				<a class="btn btn--ghost" data-r="example" href="#"><?php esc_html_e( 'Open the annotated example', 'thinkfurther' ); ?></a>
				<span class="exm-report__copied" role="status" aria-live="polite" data-assess-copied></span>
			</div>

			<div class="exm-report__filters" role="group" aria-label="<?php esc_attr_e( 'Show results', 'thinkfurther' ); ?>">
				<button type="button" class="exm-chip is-on" aria-pressed="true" data-filter="all"><?php esc_html_e( 'All', 'thinkfurther' ); ?></button>
				<button type="button" class="exm-chip" aria-pressed="false" data-filter="fail"><?php esc_html_e( 'Fails', 'thinkfurther' ); ?></button>
				<button type="button" class="exm-chip" aria-pressed="false" data-filter="warn"><?php esc_html_e( 'Warnings', 'thinkfurther' ); ?></button>
				<button type="button" class="exm-chip" aria-pressed="false" data-filter="manual"><?php esc_html_e( 'Manual checks', 'thinkfurther' ); ?></button>
			</div>

			<h3 class="exm-report__h"><?php esc_html_e( 'Recommendations for this page type', 'thinkfurther' ); ?></h3>
			<ol class="exm-results" data-r="labels"></ol>

			<h3 class="exm-report__h"><?php esc_html_e( 'Technical checks', 'thinkfurther' ); ?></h3>
			<p class="exm-report__note"><?php esc_html_e( 'Checks that apply to every page and aren\'t already covered by a recommendation above.', 'thinkfurther' ); ?></p>
			<ul class="exm-results exm-results--tech" data-r="tech"></ul>

			<?php if ( has_filter( 'tf_assess_lead_submitted' ) ) : ?>
				<form class="exm-lead" data-assess-lead novalidate>
					<h3 class="exm-report__h"><?php esc_html_e( 'Get the full report by email', 'thinkfurther' ); ?></h3>
					<p><?php esc_html_e( 'We\'ll send this report with our notes on what to fix first.', 'thinkfurther' ); ?></p>
					<div class="avc-form__grid">
						<div class="avc-field"><label for="exm-lead-name"><?php esc_html_e( 'Name', 'thinkfurther' ); ?></label><input id="exm-lead-name" name="name" autocomplete="name" /></div>
						<div class="avc-field"><label for="exm-lead-email"><?php esc_html_e( 'Work email', 'thinkfurther' ); ?></label><input id="exm-lead-email" name="email" type="email" autocomplete="email" required /></div>
					</div>
					<p class="exm-lead__consent"><label><input type="checkbox" name="consent" value="1" required /> <?php esc_html_e( 'Email me the report. Alugence may follow up about it; you can unsubscribe at any time.', 'thinkfurther' ); ?></label></p>
					<div class="avc-hp" aria-hidden="true"><label for="exm-lead-website"><?php esc_html_e( 'Leave this empty', 'thinkfurther' ); ?></label><input id="exm-lead-website" name="website" tabindex="-1" autocomplete="off" /></div>
					<button type="submit" class="btn btn--solid"><?php esc_html_e( 'Send me the report', 'thinkfurther' ); ?></button>
					<p class="exm-lead__msg" role="status" aria-live="polite" data-lead-msg></p>
				</form>
			<?php endif; ?>
		</div>

		<details class="exm-score-method" id="how-we-score">
			<summary><?php esc_html_e( 'How we score', 'thinkfurther' ); ?></summary>
			<div class="exm-score-method__body">
				<p><?php esc_html_e( 'Each result is weighted by its evidence badge. For a recommendation that is the label\'s main badge on the annotated example; for a technical check it is the badge shown next to it.', 'thinkfurther' ); ?></p>
				<table class="exm-score-method__table">
					<thead><tr><th scope="col"><?php esc_html_e( 'Badge', 'thinkfurther' ); ?></th><th scope="col"><?php esc_html_e( 'Weight', 'thinkfurther' ); ?></th></tr></thead>
					<tbody>
						<?php foreach ( $tf_weights as $tf_id => $tf_w ) : ?>
							<tr><td><?php echo tf_ex_badge( $tf_id, false ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></td><td>&times;<?php echo esc_html( (string) $tf_w ); ?></td></tr>
						<?php endforeach; ?>
					</tbody>
				</table>
				<p><?php esc_html_e( 'A pass scores 1, a warning 0.5 and a fail 0. The score is the weighted points divided by the weighted total, out of 100.', 'thinkfurther' ); ?></p>
				<p><?php esc_html_e( 'Manual checks, information-only results (such as llms.txt and speed hints) and checks that couldn\'t run are listed but left out of the score. We only mark a pass when we could verify it in your page\'s HTML, response headers, robots.txt or sitemap; we don\'t run JavaScript, so content added by scripts isn\'t seen.', 'thinkfurther' ); ?></p>
				<p><?php esc_html_e( 'A high score isn\'t a ranking promise: it means the page covers the basics we can check automatically.', 'thinkfurther' ); ?></p>
			</div>
		</details>

		<template id="exm-badge-templates">
			<?php foreach ( array_keys( $tf_badges ) as $tf_id ) : ?>
				<span data-badge="<?php echo esc_attr( $tf_id ); ?>"><?php echo tf_ex_badge( $tf_id ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></span>
			<?php endforeach; ?>
		</template>

		<div class="exm-assess__about">
			<h2 class="exm-report__h"><?php esc_html_e( 'What the assessor does', 'thinkfurther' ); ?></h2>
			<ul>
				<li><?php esc_html_e( 'Fetches your page once as AlugenceAssessor/1.0, following up to 5 redirects, plus /robots.txt, /llms.txt and your XML sitemap.', 'thinkfurther' ); ?></li>
				<li><?php esc_html_e( 'Reads the raw HTML without running scripts, so you see what crawlers that don\'t render JavaScript see.', 'thinkfurther' ); ?></li>
				<li><?php esc_html_e( 'Checks robots.txt for Googlebot, Bingbot and the AI crawlers listed in OpenAI, Anthropic, Perplexity, Google and Apple documentation.', 'thinkfurther' ); ?></li>
				<li><?php esc_html_e( 'Only checks public websites: private and internal network addresses are refused.', 'thinkfurther' ); ?></li>
			</ul>
		</div>
		<?php tf_ex_disclaimer(); ?>
		<?php tf_ex_attribution(); ?>
	</div>
</section>
<?php
get_footer();
