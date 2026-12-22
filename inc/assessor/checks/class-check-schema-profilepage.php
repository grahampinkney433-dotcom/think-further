<?php
/**
 * URL Assessor check: checks ProfilePage and Person markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Profilepage extends Tf_Assess_Schema_Check {

	public $name  = 'ProfilePage and Person markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'ProfilePage', 'types' => array( 'ProfilePage' ), 'required' => array( 'mainEntity' ), 'missing' => 'warn' ),
			array( 'label' => 'Person', 'types' => array( 'Person' ), 'required' => array( 'name' ), 'recommended' => array( 'image', 'jobTitle', 'sameAs', 'description' ) ),
		);
	}
}
