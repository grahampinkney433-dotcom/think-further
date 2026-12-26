<?php
/**
 * Template Name: AI Visibility Checker
 * Template Post Type: page
 *
 * /tools/ai-visibility-checker/: the free snapshot.
 *
 * The form lives in assets/js/ai-visibility-checker.js. It calls the REST
 * endpoint in inc/ai-visibility-checker.php, which runs the check in the
 * Alugence app. WebApplication schema is emitted from inc/seo.php.
 *
 * @package ThinkFurther
 */

get_header();

get_template_part(
	'template-parts/page-hero',
	null,
	array(
		'eyebrow' => __( 'Free tool', 'thinkfurther' ),
		'title'   => __( 'Does AI *recommend you?*', 'thinkfurther' ),
		'subline' => __( 'We ask ChatGPT and Google AI Mode three questions a customer might ask, and tell you how often they name your brand. It is free, needs no card and takes about a minute. Enter your email and we send you the full result.', 'thinkfurther' ),
	)
);
?>

<section class="section" aria-label="<?php esc_attr_e( 'AI Visibility Checker', 'thinkfurther' ); ?>">
	<div class="container">
		<div id="tf-avc" class="avc" data-avc>
			<noscript>
				<div class="form-notice form-notice--error">
					<p><?php esc_html_e( 'The checker needs JavaScript. Please turn it on, or talk to us and we will run the check with you.', 'thinkfurther' ); ?></p>
				</div>
			</noscript>
		</div>
	</div>
</section>

<section class="section section--tight" aria-label="<?php esc_attr_e( 'What this measures', 'thinkfurther' ); ?>">
	<div class="container">
		<div class="split">
			<div class="split__lead">
				<?php tf_eyebrow( __( 'How it works', 'thinkfurther' ), 'reveal' ); ?>
				<h2 class="section-head__title reveal"><?php echo wp_kses( tf_headline( __( 'Real questions, *real answers.*', 'thinkfurther' ) ), array( 'em' => array() ) ); ?></h2>
			</div>
			<div class="split__body">
				<p class="reveal"><?php esc_html_e( 'We write three questions from what you sell, such as “best coffee subscriptions in the United Kingdom”, and never mention your name. If the answer names you, it is because the AI chose to.', 'thinkfurther' ); ?></p>
				<p class="reveal"><?php esc_html_e( 'This is a snapshot of a few answers on one day. To see trends, compare competitors and find out what to fix, track your questions daily.', 'thinkfurther' ); ?></p>
				<p class="reveal"><?php tf_arrow_link( home_url( '/ai-visibility/' ), __( 'See how daily tracking works', 'thinkfurther' ) ); ?></p>
			</div>
		</div>
	</div>
</section>

<?php
while ( have_posts() ) :
	the_post();
	if ( trim( get_the_content() ) ) :
		?>
		<section class="section section--tight">
			<div class="container container--prose"><div class="prose"><?php the_content(); ?></div></div>
		</section>
		<?php
	endif;
endwhile;

get_footer();
