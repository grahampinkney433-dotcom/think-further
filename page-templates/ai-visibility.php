<?php
/**
 * Template Name: AI Visibility (product)
 * Template Post Type: page
 *
 * /ai-visibility/: the software product. Plans, FAQs and links come from
 * inc/ai-visibility-app.php. Consultancy prices stay on /pricing/.
 *
 * @package ThinkFurther
 */

get_header();

$tf_trial = tf_app_url( '/signup?plan=starter' );
$tf_steps = array(
	array( __( 'Add the questions your customers ask', 'thinkfurther' ), __( 'Give us your website and we suggest questions to start with. Edit them, add your own, or import a list.', 'thinkfurther' ) ),
	array( __( 'See what AI says, every day', 'thinkfurther' ), __( 'Read each full answer: whether it names you, where you come in the list, and which web pages it relied on.', 'thinkfurther' ) ),
	array( __( 'Fix what holds you back', 'thinkfurther' ), __( 'Get a ranked list of actions, each with the evidence behind it: pages to improve, sites to appear on, claims to correct.', 'thinkfurther' ) ),
	array( __( 'Check that it worked', 'thinkfurther' ), __( 'Mark an action done and we compare before and after, against questions you did not touch.', 'thinkfurther' ) ),
);
$tf_can   = array(
	array( __( 'Visibility', 'thinkfurther' ), __( 'How often AI names you, how you compare with competitors, and what it says about you. Each rate shows its margin of error.', 'thinkfurther' ) ),
	array( __( 'Sources', 'thinkfurther' ), __( 'Which sites shape the answers, and which ones mention your competitors but not you.', 'thinkfurther' ) ),
	array( __( 'Accuracy', 'thinkfurther' ), __( 'Claims checked against your own fact sheet, so you hear about a wrong price or a dropped product.', 'thinkfurther' ) ),
	array( __( 'Your website', 'thinkfurther' ), __( 'Can AI crawlers reach your pages and read them? See the problems, and which bots visit.', 'thinkfurther' ) ),
	array( __( 'Leads and revenue', 'thinkfurther' ), __( 'Visits, leads and orders that came from AI. What we measured, what customers told you and what we estimate are never mixed.', 'thinkfurther' ) ),
	array( __( 'Reports', 'thinkfurther' ), __( 'A plain-English brief each Monday, PDF reports, shared links, and data for your own tools.', 'thinkfurther' ) ),
);
?>

<section class="page-hero theme-dark">
	<div class="page-hero__grid" aria-hidden="true"></div>
	<div class="container">
		<?php
		get_template_part( 'template-parts/breadcrumbs' );
		tf_eyebrow( __( 'AI Visibility software', 'thinkfurther' ), 'reveal' );
		?>
		<h1 class="page-hero__title reveal"><?php echo wp_kses( tf_headline( __( 'Know what AI says about you. *Then change it.*', 'thinkfurther' ) ), array( 'em' => array() ) ); ?></h1>
		<p class="page-hero__subline reveal"><?php esc_html_e( 'Your customers ask ChatGPT, Gemini and Google\'s AI what to buy. See whether they name you, who they name instead, and what to do about it. From $10 a month.', 'thinkfurther' ); ?></p>
		<div class="app-actions reveal">
			<a class="btn btn--volt btn--lg" data-app-link href="<?php echo esc_url( $tf_trial ); ?>"><?php esc_html_e( 'Start 7-day free trial', 'thinkfurther' ); ?> <span aria-hidden="true">&rarr;</span></a>
			<a class="arrow-link arrow-link--light" href="<?php echo esc_url( home_url( '/tools/ai-visibility-checker/' ) ); ?>"><span class="arrow-link__label"><?php esc_html_e( 'Or check your brand free', 'thinkfurther' ); ?></span><span class="arrow-link__arrow" aria-hidden="true">&rarr;</span></a>
		</div>
		<p class="app-note reveal"><?php esc_html_e( '7 days free, then $10 a month. Card needed. We email you 2 days before the first payment, and you can cancel in one click.', 'thinkfurther' ); ?></p>
	</div>
</section>

<section class="section" aria-label="<?php esc_attr_e( 'How it works', 'thinkfurther' ); ?>">
	<div class="container">
		<div class="section-head">
			<?php tf_eyebrow( __( 'How it works', 'thinkfurther' ), 'reveal' ); ?>
			<h2 class="section-head__title reveal"><?php echo wp_kses( tf_headline( __( 'From answer *to action.*', 'thinkfurther' ) ), array( 'em' => array() ) ); ?></h2>
		</div>
		<ol class="app-grid app-grid--four">
			<?php foreach ( $tf_steps as $tf_i => $tf_step ) : ?>
				<li class="offer offer--light">
					<p class="offer__num" aria-hidden="true"><?php echo esc_html( str_pad( (string) ( $tf_i + 1 ), 2, '0', STR_PAD_LEFT ) ); ?></p>
					<h3 class="offer__title"><?php echo esc_html( $tf_step[0] ); ?></h3>
					<p><?php echo esc_html( $tf_step[1] ); ?></p>
				</li>
			<?php endforeach; ?>
		</ol>
	</div>
</section>

<section class="section section--tight" aria-label="<?php esc_attr_e( 'What you get', 'thinkfurther' ); ?>">
	<div class="container">
		<div class="section-head">
			<?php tf_eyebrow( __( 'What you get', 'thinkfurther' ), 'reveal' ); ?>
			<h2 class="section-head__title reveal"><?php esc_html_e( 'Everything in one place, on every plan and in the trial', 'thinkfurther' ); ?></h2>
		</div>
		<div class="app-grid app-grid--three">
			<?php foreach ( $tf_can as $tf_item ) : ?>
				<div class="offer offer--light">
					<h3 class="offer__title"><?php echo esc_html( $tf_item[0] ); ?></h3>
					<p><?php echo esc_html( $tf_item[1] ); ?></p>
				</div>
			<?php endforeach; ?>
		</div>
	</div>
</section>

<section id="plans" class="section" aria-label="<?php esc_attr_e( 'Plans', 'thinkfurther' ); ?>">
	<div class="container">
		<div class="section-head">
			<?php tf_eyebrow( __( 'Plans', 'thinkfurther' ), 'reveal' ); ?>
			<h2 class="section-head__title reveal"><?php esc_html_e( 'Simple monthly prices', 'thinkfurther' ); ?></h2>
			<p class="app-lead"><?php esc_html_e( 'Every plan checks ChatGPT, Gemini, Google AI Overviews and Google AI Mode daily, and Perplexity weekly. Invite as many people as you like. No charges beyond your plan.', 'thinkfurther' ); ?></p>
			<div class="pricing-toggle pricing-toggle--light" role="group" aria-label="<?php esc_attr_e( 'Currency', 'thinkfurther' ); ?>">
				<button type="button" class="pricing-toggle__btn is-active" data-currency="usd" aria-pressed="true">USD $</button>
				<button type="button" class="pricing-toggle__btn" data-currency="gbp" aria-pressed="false">GBP &pound;</button>
			</div>
		</div>
		<div class="pricing-grid">
			<?php foreach ( tf_app_plans() as $tf_id => $tf_plan ) : ?>
				<article class="pricing-card">
					<h3 class="pricing-card__name"><?php echo esc_html( $tf_plan['name'] ); ?></h3>
					<p class="pricing-card__price">
						<span data-price-gbp hidden>&pound;<?php echo esc_html( $tf_plan['gbp'] ); ?></span>
						<span data-price-usd>$<?php echo esc_html( $tf_plan['usd'] ); ?></span>
					</p>
					<p class="pricing-card__duration app-terms"><?php esc_html_e( 'a month, plus tax where it applies', 'thinkfurther' ); ?></p>
					<ul class="pricing-card__list">
						<?php foreach ( $tf_plan['includes'] as $tf_inc ) : ?>
							<li><?php echo esc_html( $tf_inc ); ?></li>
						<?php endforeach; ?>
					</ul>
					<p class="pricing-card__best"><strong><?php esc_html_e( 'Best for:', 'thinkfurther' ); ?></strong> <?php echo esc_html( $tf_plan['best'] ); ?></p>
					<div class="pricing-card__actions">
						<a class="btn btn--solid" data-app-link data-app-currency href="<?php echo esc_url( tf_app_url( '/signup?plan=' . $tf_id . '&currency=usd' ) ); ?>"><?php echo esc_html( 'starter' === $tf_id ? __( 'Start 7-day free trial', 'thinkfurther' ) : sprintf( /* translators: %s: plan. */ __( 'Choose %s', 'thinkfurther' ), $tf_plan['name'] ) ); ?></a>
						<p class="pricing-card__duration app-terms"><?php echo esc_html( 'starter' === $tf_id ? __( 'The free trial becomes this plan unless you cancel.', 'thinkfurther' ) : __( 'Paid from the first day. Or start with the free trial and move up.', 'thinkfurther' ) ); ?></p>
					</div>
				</article>
			<?php endforeach; ?>
		</div>
		<p class="app-note"><?php esc_html_e( 'The trial checks 10 questions a day. Coming soon to every plan: Google Analytics, Search Console, Adobe Analytics, publishing to your website, Google Ads and single sign-on.', 'thinkfurther' ); ?></p>
		<p class="app-note"><?php esc_html_e( 'Want us to do the work with you?', 'thinkfurther' ); ?> <a href="<?php echo esc_url( home_url( '/pricing/' ) ); ?>"><?php esc_html_e( 'See consultancy prices', 'thinkfurther' ); ?></a>.</p>
	</div>
</section>

<section class="section section--tight" aria-label="<?php esc_attr_e( 'How we measure', 'thinkfurther' ); ?>">
	<div class="container">
		<div class="split">
			<div class="split__lead">
				<?php tf_eyebrow( __( 'How we measure', 'thinkfurther' ), 'reveal' ); ?>
				<h2 class="section-head__title reveal"><?php echo wp_kses( tf_headline( __( 'Numbers you can *check.*', 'thinkfurther' ) ), array( 'em' => array() ) ); ?></h2>
			</div>
			<div class="split__body">
				<p class="reveal"><?php esc_html_e( 'Every figure links to the answers behind it, and says whether it was measured, reported by a customer or estimated. AI answers vary, so we show a range, and call something a change only when it is bigger than the usual ups and downs.', 'thinkfurther' ); ?></p>
				<p class="reveal"><?php tf_arrow_link( tf_app_url( '/docs/methodology' ), __( 'Read our methods and their limits', 'thinkfurther' ) ); ?></p>
			</div>
		</div>
	</div>
</section>

<?php
while ( have_posts() ) :
	the_post();
	if ( trim( get_the_content() ) ) :
		?>
		<section class="section section--tight"><div class="container container--prose"><div class="prose"><?php the_content(); ?></div></div></section>
		<?php
	endif;
endwhile;

tf_faq_section( __( 'FAQs', 'thinkfurther' ), __( 'Questions, *answered plainly.*', 'thinkfurther' ), tf_app_faqs() );
?>

<section class="cta-band section" aria-label="<?php esc_attr_e( 'Start', 'thinkfurther' ); ?>">
	<div class="container">
		<div class="cta-band__panel theme-dark reveal">
			<div class="cta-band__glow" aria-hidden="true"></div>
			<h2 class="cta-band__title"><?php echo wp_kses( tf_headline( __( 'See where you *stand today.*', 'thinkfurther' ) ), array( 'em' => array() ) ); ?></h2>
			<div class="cta-band__actions">
				<a class="btn btn--volt btn--lg" data-app-link href="<?php echo esc_url( $tf_trial ); ?>"><?php esc_html_e( 'Start 7-day free trial', 'thinkfurther' ); ?> <span aria-hidden="true">&rarr;</span></a>
				<a class="arrow-link arrow-link--light" href="<?php echo esc_url( home_url( '/tools/ai-visibility-checker/' ) ); ?>"><span class="arrow-link__label"><?php esc_html_e( 'Check your brand free', 'thinkfurther' ); ?></span><span class="arrow-link__arrow" aria-hidden="true">&rarr;</span></a>
			</div>
		</div>
	</div>
</section>

<?php
get_footer();
