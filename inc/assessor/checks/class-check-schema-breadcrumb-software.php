<?php
/**
 * URL Assessor check: checks BreadcrumbList and SoftwareApplication markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Breadcrumb_Software extends Tf_Assess_Schema_Check {

	public $name  = 'BreadcrumbList and SoftwareApplication markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'BreadcrumbList', 'types' => array( 'BreadcrumbList' ), 'required' => array( 'itemListElement' ) ),
			array( 'label' => 'SoftwareApplication', 'types' => self::software_types(), 'required' => array( 'name' ), 'recommended' => array( 'applicationCategory', 'offers' ), 'missing' => 'warn' ),
		);
	}
}
