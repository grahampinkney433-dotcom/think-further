<?php
/**
 * Template Name: Free Tool
 * Template Post Type: page
 *
 * A tool from the Alugence Tools plugin, with its supporting copy underneath.
 * The page excerpt is the line under the heading.
 *
 * @package ThinkFurther
 */

get_header();

while ( have_posts() ) :
	the_post();
	get_template_part(
		'template-parts/page-hero',
		null,
		array(
			'eyebrow' => __( 'Free tool', 'thinkfurther' ),
			'title'   => get_the_title(),
			'subline' => has_excerpt() ? get_the_excerpt() : '',
		)
	);
	?>
	<section class="section">
		<div class="container container--prose">
			<div class="prose">
				<?php the_content(); ?>
			</div>
		</div>
	</section>
	<?php
endwhile;

get_template_part( 'template-parts/cta' );
get_footer();
