<?php
/**
 * /examples/assess/ — URL Assessor (front end built in Phase 4).
 *
 * @package ThinkFurther
 */

get_header();
?>
<section class="page-hero theme-dark exm-hero exm-hero--compact">
	<div class="container">
		<?php get_template_part( 'template-parts/breadcrumbs' ); ?>
		<h1 class="page-hero__title"><?php esc_html_e( 'URL Assessor', 'thinkfurther' ); ?></h1>
	</div>
</section>
<?php
get_footer();
