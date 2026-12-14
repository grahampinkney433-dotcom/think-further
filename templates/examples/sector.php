<?php
/**
 * /examples/{sector}/ — sector landing.
 *
 * @package ThinkFurther
 */

get_header();
$tf_ctx    = tf_ex_context();
$tf_sector = $tf_ctx['sector'];
$tf_total  = array_sum( wp_list_pluck( $tf_sector['pages'], 'labels' ) );
?>
<section class="page-hero theme-dark exm-hero exm-hero--compact">
	<div class="page-hero__grid" aria-hidden="true"></div>
	<div class="container">
		<?php get_template_part( 'template-parts/breadcrumbs' ); ?>
		<?php tf_eyebrow( __( 'Optimised page examples', 'thinkfurther' ) ); ?>
		<h1 class="page-hero__title"><?php echo esc_html( sprintf( /* translators: %s sector */ __( '%s page examples', 'thinkfurther' ), $tf_sector['name'] ) ); ?></h1>
		<p class="page-hero__subline">
			<?php
			echo esc_html(
				sprintf(
					/* translators: 1: brand, 2: description, 3: pages, 4: labels */
					__( '%1$s is %2$s. It\'s fictional: a complete example site with %3$d annotated page types and %4$d labelled elements.', 'thinkfurther' ),
					$tf_sector['brand'],
					$tf_sector['what'],
					count( $tf_sector['pages'] ),
					$tf_total
				)
			);
			?>
		</p>
	</div>
</section>

<?php tf_ex_sector_nav( $tf_sector['id'] ); ?>

<section class="section" aria-label="<?php esc_attr_e( 'Page types', 'thinkfurther' ); ?>">
	<div class="container">
		<ol class="exm-pagelist">
			<?php foreach ( $tf_sector['pages'] as $tf_i => $tf_p ) : ?>
				<li class="exm-pagelist__item">
					<a href="<?php echo esc_url( tf_ex_url( $tf_sector['id'], $tf_p['slug'] ) ); ?>">
						<?php echo tf_ex_wireframe( $tf_p['page_type'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
						<span class="exm-pagelist__body">
							<span class="exm-pagelist__num"><?php echo esc_html( str_pad( (string) ( $tf_i + 1 ), 2, '0', STR_PAD_LEFT ) ); ?></span>
							<span class="exm-pagelist__title"><?php echo esc_html( $tf_p['title'] ); ?></span>
							<span class="exm-pagelist__summary"><?php echo esc_html( $tf_p['summary'] ); ?></span>
							<span class="exm-count"><?php echo esc_html( sprintf( /* translators: %d labels */ _n( '%d label', '%d labels', $tf_p['labels'], 'thinkfurther' ), $tf_p['labels'] ) ); ?></span>
						</span>
					</a>
				</li>
			<?php endforeach; ?>
		</ol>
		<p><a class="btn btn--solid" href="<?php echo esc_url( tf_ex_url( $tf_sector['id'], $tf_sector['pages'][0]['slug'] ) . '#tour' ); ?>"><?php echo esc_html( sprintf( /* translators: %s sector */ __( 'Start the %s tour', 'thinkfurther' ), strtolower( $tf_sector['name'] ) ) ); ?> <span aria-hidden="true">&rarr;</span></a></p>
		<?php tf_ex_disclaimer(); ?>
		<?php tf_ex_attribution(); ?>
	</div>
</section>

<?php
get_template_part( 'template-parts/cta' );
get_footer();
