<?php
/**
 * URL Assessor check: checks Product and Offer markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Product extends Tf_Assess_Schema_Check {

	public $name  = 'Product markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'Product', 'types' => array( 'Product', 'ProductGroup' ), 'required' => array( 'name', 'offers|hasVariant.offers' ), 'recommended' => array( 'image', 'brand.name', 'sku|gtin|gtin13|gtin14|mpn', 'aggregateRating' ) ),
		);
	}
}
