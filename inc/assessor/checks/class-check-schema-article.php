<?php
/**
 * URL Assessor check: checks Article markup with author and dates.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Article extends Tf_Assess_Schema_Check {

	public $name  = 'Article markup';
	public $badge = 'google-guidance';

	protected function expect( Tf_Assess_Context $ctx ) {
		return array(
			array( 'label' => 'Article', 'types' => self::article_types(), 'required' => array( 'headline', 'author.name|author.@id', 'datePublished' ), 'recommended' => array( 'dateModified', 'image', 'author.url' ) ),
		);
	}
}
