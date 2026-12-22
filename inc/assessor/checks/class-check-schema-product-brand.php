<?php
/**
 * URL Assessor check: checks the brand connected in Product markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Product_Brand extends Tf_Assess_Schema_Check {

	public $name  = 'Brand in product markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'Product', 'types' => array( 'Product', 'ProductGroup' ), 'required' => array( 'name', 'brand.name|brand.@id' ), 'recommended' => array( 'brand.url|brand.sameAs' ) ),
		);
	}
}
