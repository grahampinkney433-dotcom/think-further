<?php
/**
 * Template Name: AlugenceBot
 * Template Post Type: page
 *
 * /bot/: who our crawler is and how to stop it. The crawler's user agent
 * links here, so keep the address.
 *
 * @package ThinkFurther
 */

get_header();
get_template_part(
	'template-parts/page-hero',
	null,
	array(
		'eyebrow' => __( 'For website owners', 'thinkfurther' ),
		'title'   => __( 'About *AlugenceBot*', 'thinkfurther' ),
		'subline' => __( 'The crawler behind Alugence AI Visibility: what it reads, why, and how to block it.', 'thinkfurther' ),
	)
);
?>
<section class="section">
	<div class="container container--prose">
		<div class="prose">
			<h2><?php esc_html_e( 'What it does', 'thinkfurther' ); ?></h2>
			<p><?php esc_html_e( 'AlugenceBot reads public web pages so that our customers can see whether AI assistants are able to read their website. It checks the customer\'s own site. It may also read single public pages that AI answers link to.', 'thinkfurther' ); ?></p>
			<p><?php esc_html_e( 'It does not log in, fill in forms, buy anything or try to get past blocks. We do not use what it reads to train AI models.', 'thinkfurther' ); ?></p>

			<h2><?php esc_html_e( 'How to recognise it', 'thinkfurther' ); ?></h2>
			<p><?php esc_html_e( 'Every request contains the name AlugenceBot and a link to this page. For example:', 'thinkfurther' ); ?></p>
			<pre><code>AlugenceBot/1.0 (+https://alugence.ai/bot)</code></pre>
			<p><?php esc_html_e( 'For a customer who wants to know whether their site blocks AI crawlers, we also request their home page once for each crawler, using that crawler\'s name. Those requests say “AlugenceBot access check” as well, so they cannot be mistaken for the real thing.', 'thinkfurther' ); ?></p>

			<h2><?php esc_html_e( 'How to block it', 'thinkfurther' ); ?></h2>
			<p><?php esc_html_e( 'Add this to your robots.txt file. Our site checks follow it. They still read robots.txt and the home page, so that we can tell the customer who asked.', 'thinkfurther' ); ?></p>
			<pre><code>User-agent: AlugenceBot
Disallow: /</code></pre>
			<p><?php esc_html_e( 'To stop every request, block the name AlugenceBot at your server or firewall.', 'thinkfurther' ); ?></p>

			<h2><?php esc_html_e( 'Something wrong?', 'thinkfurther' ); ?></h2>
			<p>
				<?php esc_html_e( 'Tell us the website and the time of the requests, and we will look into it:', 'thinkfurther' ); ?>
				<a href="mailto:<?php echo esc_attr( antispambot( tf_option( 'tf_contact_email' ) ) ); ?>"><?php echo esc_html( antispambot( tf_option( 'tf_contact_email' ) ) ); ?></a>
			</p>
			<?php
			while ( have_posts() ) :
				the_post();
				the_content();
			endwhile;
			?>
		</div>
	</div>
</section>
<?php
get_footer();
