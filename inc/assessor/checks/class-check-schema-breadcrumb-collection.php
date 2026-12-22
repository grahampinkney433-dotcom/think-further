<?php
/**
 * URL Assessor check: checks BreadcrumbList and CollectionPage markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Breadcrumb_Collection extends Tf_Assess_Schema_Check {

	public $name  = 'BreadcrumbList and CollectionPage markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'BreadcrumbList', 'types' => array( 'BreadcrumbList' ), 'required' => array( 'itemListElement' ) ),
			array( 'label' => 'CollectionPage', 'types' => array( 'CollectionPage' ), 'required' => array( 'name|headline' ), 'recommended' => array( 'mainEntity|hasPart' ), 'missing' => 'warn' ),
		);
	}
}
